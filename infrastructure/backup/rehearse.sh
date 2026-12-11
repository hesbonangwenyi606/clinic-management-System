#!/usr/bin/env bash
# Run only with fresh dedicated local PostgreSQL 16 and MinIO fixtures.
set -euo pipefail
umask 077

directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$directory/../.." && pwd)
cd "$root"
source_database=cms13_recovery_source_test
target_database=cms13_recovery_target_test
[[ "${CMS_TEST_DATABASE:-false}" == true && "${PGHOST:-}" == 127.0.0.1 &&
  "${PGPORT:-}" =~ ^[1-9][0-9]{3,4}$ && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]] ||
  { echo 'A dedicated PostgreSQL fixture with independently generated synthetic credentials is required.' >&2; exit 1; }
[[ ${CMS_BACKUP_REMOTE:-} == synthetic:cms13-recovery/backup ]] ||
  { echo 'The isolated synthetic MinIO remote is required.' >&2; exit 1; }
[[ -f "${RCLONE_CONFIG:?Set a loopback MinIO test configuration}" && $(stat -c '%a' -- "$RCLONE_CONFIG") == 600 ]] ||
  { echo 'A private MinIO fixture configuration is required.' >&2; exit 1; }
[[ $(rclone config redacted synthetic | awk -F ' = ' '$1=="endpoint" {print $2}') =~ ^http://127\.0\.0\.1:[0-9]{4,5}$ ]] ||
  { echo 'The S3 fixture must be on loopback.' >&2; exit 1; }
[[ $(pg_dump --version) == 'pg_dump (PostgreSQL) 16.'* && $(pg_restore --version) == 'pg_restore (PostgreSQL) 16.'* ]] ||
  { echo 'PostgreSQL 16 backup clients are required for this rehearsal.' >&2; exit 1; }

admin_password=$PGPASSWORD
work=$(mktemp -d "${TMPDIR:-/tmp}/cms13-rehearsal.XXXXXX")
trap 'gpgconf --homedir "$work/keys" --kill gpg-agent >/dev/null 2>&1 || true; gpgconf --homedir "$work/wrong" --kill gpg-agent >/dev/null 2>&1 || true; rm -rf -- "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -m 700 "$work/backup" "$work/keys" "$work/public" "$work/wrong" "$work/metrics" "$work/fault"
export CMS_BACKUP_DIRECTORY="$work/backup" CMS_BACKUP_METRICS_DIR="$work/metrics"
export CMS_BACKUP_ENVIRONMENT=synthetic-test CMS_EXPECTED_DATABASE="$source_database"
export CMS_BACKUP_MIN_FREE_KB=1024 CMS_RESTORE_MIN_FREE_KB=1024 CMS_RESTORE_TARGET_MIN_FREE_KB=1024
export CMS_BACKUP_TIMEOUT_SECONDS=120 CMS_BACKUP_TRANSFER_TIMEOUT_SECONDS=20
export CMS_DEPLOY_LOCK_FILE="$work/operations.lock" CMS_DEPLOY_STATE_FILE="$work/release.json"
export CMS_RELEASE_REVISION=$(git rev-parse HEAD)
export CMS_AUTH_EMAIL_OUTBOX_KEY=$(openssl rand -hex 32) CMS_MFA_KEY=$(openssl rand -hex 32)
export CMS_RECOVERY_TEST_PASSWORD=$(openssl rand -hex 32)
touch "$CMS_DEPLOY_LOCK_FILE"
export PGDATABASE="$source_database" PGCONNECT_TIMEOUT=4 PGSSLMODE=disable
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS

db() { psql -XwqAt -v ON_ERROR_STOP=1 "$@"; }
reject() {
  local label=$1 expected=$2
  shift 2
  if "$@" >"$work/fault.log" 2>&1 || ! grep -Fq -- "$expected" "$work/fault.log"; then
    echo "FAIL $label" >&2
    cat "$work/fault.log" >&2
    return 1
  fi
  echo "PASS $label"
}
[[ "$(db -c "SELECT current_database(), current_setting('server_version_num')::integer / 10000")" == "$source_database|16" ]] ||
  { echo 'Unexpected PostgreSQL source.' >&2; exit 1; }
[[ "$(db -c "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace")" == 0 ]] ||
  { echo 'The PostgreSQL source must be empty.' >&2; exit 1; }
db -c "CREATE DATABASE $target_database"
for role in migrator api worker backup; do openssl rand -hex 32 > "$work/$role.password"; done
export CMS_MIGRATOR_PASSWORD_FILE="$work/migrator.password" CMS_API_PASSWORD_FILE="$work/api.password"
export CMS_WORKER_PASSWORD_FILE="$work/worker.password" CMS_BACKUP_PASSWORD_FILE="$work/backup.password"
export CMS_BACKUP_DATABASE_URL_FILE="$work/backup.url" CMS_RESTORE_TEST_DATABASE_URL_FILE="$work/restore.url"
export CMS_RESTORE_CONFIRM_DATABASE="$target_database" CMS_RESTORE_DATA_MOUNT="$work"
printf 'postgresql://cms_backup:%s@127.0.0.1:%s/%s\n' "$(cat "$work/backup.password")" "$PGPORT" "$source_database" > "$work/backup.url"
printf 'postgresql://postgres:%s@127.0.0.1:%s/%s\n' "$admin_password" "$PGPORT" "$target_database" > "$work/restore.url"
printf 'postgresql://cms_migrator:%s@127.0.0.1:%s/%s?schema=public\n' "$(cat "$work/migrator.password")" "$PGPORT" "$source_database" > "$work/migrator.url"

"$root/infrastructure/postgres/provision.sh"
DATABASE_URL_FILE="$work/migrator.url" node "$root/apps/api/scripts/migrate-production.cjs"
db -f "$directory/rehearsal-fixtures.sql"
pnpm --filter @cms/api exec tsx ../../infrastructure/backup/test-recovery-keys.ts seed
snapshot() {
  db <<'SQL'
SELECT format(
  'SELECT %L, coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)), ''[]''::jsonb) FROM public.%I t;',
  tablename, tablename
)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C"
\gexec
SELECT 'sequence state', p.last_value, p.is_called, v.last_value, v.is_called
FROM patient_number_seq p CROSS JOIN visit_number_seq v;
SELECT 'constraint', conrelid::regclass, conname, pg_get_constraintdef(oid)
FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY conname COLLATE "C";
SQL
}
snapshot > "$work/source-state"
financial_integrity() {
  db <<'SQL'
SELECT (SELECT sum("amountCents") FROM "Invoice"),
  sum(p."amountCents"), sum(p."amountCents") FILTER (WHERE r.id IS NULL),
  bool_and(a."invoiceId"=p."invoiceId")
FROM "Payment" p
LEFT JOIN "PaymentReversal" r ON r."paymentId"=p.id
JOIN "MpesaAttempt" a ON a."invoiceId"=p."invoiceId";
SQL
}
financial_integrity | grep -qx '18000|11000|7000|t'

export GNUPGHOME="$work/keys"
gpg_public() { gpg --batch --pinentry-mode loopback --passphrase '' "$@" 2>"$work/gpg.log"; }
gpg_public --quick-generate-key 'Synthetic Backup Recovery <recovery@example.invalid>' ed25519 sign 1d
recovery_primary=$(gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr" {print $10; exit}')
gpg_public --quick-add-key "$recovery_primary" cv25519 encr 1d
export CMS_BACKUP_GPG_RECIPIENT=$(gpg --batch --with-colons --list-keys "$recovery_primary" |
  awk -F: '$1=="sub" && $12 ~ /e/ { encryption=1 } encryption && $1=="fpr" {print $10; exit}')
gpg_public --export "$recovery_primary" > "$work/receipt-keyring.gpg"
GNUPGHOME="$work/public" gpg_public --import "$work/receipt-keyring.gpg"

started=$(date +%s)
GNUPGHOME="$work/public" RCLONE_S3_ENDPOINT=http://127.0.0.1:1 \
  RCLONE_CONFIG_SYNTHETIC_ENDPOINT=http://127.0.0.1:1 "$directory/backup.sh"
echo 'PASS protected offsite endpoint overrides inherited rclone endpoint settings'
echo "PASS PostgreSQL backup and S3-compatible transfer, elapsed $(( $(date +%s) - started )) seconds"
shopt -s nullglob
backups=("$work/backup/"*.dump.gpg)
[[ ${#backups[@]} == 1 ]]
artifact=${backups[0]}
reject 'production offsite over HTTP' 'requires an HTTPS endpoint' \
  env -u CMS_TEST_DATABASE "$directory/upload-backup.sh" artifact "$artifact"
sed 's|^endpoint = .*|endpoint = https://127.0.0.1:1|' "$RCLONE_CONFIG" > "$work/https-rclone.conf"
mkdir "$work/old-rclone"
cat > "$work/old-rclone/rclone" <<'SH'
#!/usr/bin/env bash
case " $* " in
  *" config redacted "*) exec "$CMS_REHEARSAL_RCLONE" "$@" ;;
  *" version "*) printf '%s\n' 'rclone v1.75.0' ;;
  *) exit 90 ;;
esac
SH
chmod 700 "$work/old-rclone/rclone"
reject 'production offsite with pre-downgrade-protection client' 'requires stable rclone 1.76.0 or newer' \
  env -u CMS_TEST_DATABASE PATH="$work/old-rclone:$PATH" CMS_REHEARSAL_RCLONE="$(command -v rclone)" \
  RCLONE_CONFIG="$work/https-rclone.conf" "$directory/upload-backup.sh" artifact "$artifact"
manifest=${artifact%.dump.gpg}.manifest.json
manifest_hash=$(sha256sum < "$manifest")
manifest_hash=${manifest_hash%% *}
grep -Eq '^cms_backup_last_verified_timestamp_seconds [0-9]+$' "$work/metrics/cms-backup.prom"
mkdir "$work/retrieved"
rclone copyto "$CMS_BACKUP_REMOTE/${artifact##*/}" "$work/retrieved/${artifact##*/}"
rclone copyto "$CMS_BACKUP_REMOTE/${manifest##*/}" "$work/retrieved/${manifest##*/}"
cmp -- "$artifact" "$work/retrieved/${artifact##*/}"
cmp -- "$manifest" "$work/retrieved/${manifest##*/}"
retrieved="$work/retrieved/${artifact##*/}"
"$directory/verify-backup.sh" "$retrieved" "$manifest_hash"
reject 'missing private recovery key' 'integrity verification failed' env GNUPGHOME="$work/public" "$directory/verify-backup.sh" "$retrieved" "$manifest_hash"
GNUPGHOME="$work/wrong" gpg_public --quick-generate-key 'Synthetic Wrong Key <wrong@example.invalid>' ed25519 sign 1d
wrong=$(GNUPGHOME="$work/wrong" gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr" {print $10; exit}')
GNUPGHOME="$work/wrong" gpg_public --quick-add-key "$wrong" cv25519 encr 1d
reject 'wrong backup recovery key' 'integrity verification failed' env GNUPGHOME="$work/wrong" "$directory/verify-backup.sh" "$retrieved" "$manifest_hash"
cp -- "$manifest" "$work/fault/"
reject 'missing backup' 'missing or invalid' "$directory/verify-backup.sh" "$work/fault/${artifact##*/}" "$manifest_hash"
reject 'missing backup configuration' 'Set CMS_BACKUP_DIRECTORY' env -u CMS_BACKUP_DIRECTORY "$directory/backup.sh"
reject 'unsafe backup database' 'Synthetic backups require a _test database' env CMS_EXPECTED_DATABASE=production "$directory/backup.sh"
reject 'insufficient backup disk' 'Insufficient free storage' env CMS_BACKUP_MIN_FREE_KB=99999999999 "$directory/backup.sh"
(
  exec 9>"$work/backup/.backup.lock"
  flock -x 9
  reject 'concurrent backup' 'Another backup or retention operation' "$directory/backup.sh"
)
sed 's/@127.0.0.1:[0-9]*\//@127.0.0.1:1\//' "$work/backup.url" > "$work/disconnected.url"
reject 'database connectivity failure' 'PostgreSQL backup connection' env CMS_BACKUP_DATABASE_URL_FILE="$work/disconnected.url" "$directory/backup.sh"
reject 'unavailable encryption recipient' 'Backup encryption failed' env CMS_BACKUP_GPG_RECIPIENT=FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF "$directory/backup.sh"
sed 's|^endpoint = .*|endpoint = http://127.0.0.1:1|' "$RCLONE_CONFIG" > "$work/disconnected-rclone.conf"
reject 'offsite upload failure' 'Offsite upload failed' env CMS_BACKUP_TRANSFER_TIMEOUT_SECONDS=10 RCLONE_CONFIG="$work/disconnected-rclone.conf" "$directory/backup.sh"
[[ -f "$artifact" && -f "$manifest" ]]
[[ -z $(find "$work/backup" -maxdepth 1 -type d -name '.backup.*' -print) ]]
"$directory/retention.sh" | grep -q 'Retention dry-run'
echo 'PASS retention dry run'
cp -- "$retrieved" "$work/fault/"
cp -- "$manifest" "$work/fault/"
corrupted="$work/fault/${artifact##*/}"
corrupted_manifest="$work/fault/${manifest##*/}"
chmod 600 "$corrupted" "$corrupted_manifest"
node - "$corrupted" <<'NODE'
const fs = require('node:fs');
const file = process.argv[2];
const data = fs.readFileSync(file);
data[Math.floor(data.length / 2)] ^= 0xff;
fs.writeFileSync(file, data);
NODE
reject 'corrupted ciphertext' 'Backup metadata validation failed' "$directory/verify-backup.sh" "$corrupted" "$manifest_hash"
printf 'not valid JSON\n' > "$corrupted_manifest"
invalid_hash=$(sha256sum < "$corrupted_manifest")
reject 'invalid backup manifest' 'Backup metadata validation failed' "$directory/verify-backup.sh" "$corrupted" "${invalid_hash%% *}"
node - "$manifest" "$corrupted_manifest" "$corrupted" <<'NODE'
const fs = require('node:fs');
const crypto = require('node:crypto');
const [original, destination, artifact] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(original, 'utf8'));
manifest.ciphertextSha256 = crypto.createHash('sha256').update(fs.readFileSync(artifact)).digest('hex');
fs.writeFileSync(destination, JSON.stringify(manifest));
NODE
altered_hash=$(sha256sum < "$corrupted_manifest")
reject 'tampered archive with matching checksum' 'integrity verification failed' "$directory/verify-backup.sh" "$corrupted" "${altered_hash%% *}"

restore="$root/infrastructure/recovery/restore-test.sh"
reject 'unsafe restore target' 'explicitly confirmed _test database' env CMS_RESTORE_CONFIRM_DATABASE=production "$restore" "$retrieved" "$manifest_hash"
reject 'test safety flag' 'CMS_TEST_DATABASE=true' env CMS_TEST_DATABASE=false "$restore" "$retrieved" "$manifest_hash"
(
  exec 9>"$CMS_DEPLOY_LOCK_FILE"
  flock -x 9
  reject 'concurrent restore' 'other recovery operation' "$restore" "$retrieved" "$manifest_hash"
  reject 'concurrent deployment prevents backup' 'deployment or recovery operation' "$directory/backup.sh"
)
cp -- "$retrieved" "$work/fault/"
node - "$manifest" "$corrupted_manifest" <<'NODE'
const fs = require('node:fs');
const [original, destination] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(original, 'utf8'));
manifest.migrationFingerprint = '0'.repeat(64);
fs.writeFileSync(destination, JSON.stringify(manifest));
NODE
mismatched_hash=$(sha256sum < "$corrupted_manifest")
reject 'restore incompatible migration fingerprint' 'does not match the checked-out release' "$restore" "$corrupted" "${mismatched_hash%% *}"
started=$(date +%s)
"$restore" "$retrieved" "$manifest_hash"
export PGDATABASE="$target_database"
PGDATABASE="$target_database" CMS_EXPECTED_DATABASE="$target_database" CMS_LEGACY_OWNER=postgres "$root/infrastructure/postgres/provision.sh"
PGUSER=cms_migrator PGPASSWORD="$(cat "$work/migrator.password")" db -f "$root/apps/api/prisma/production-grants.sql"
CMS_EXPECTED_DATABASE="$target_database" "$root/infrastructure/postgres/verify-runtime.sh"
snapshot > "$work/restored-state"
financial_integrity | grep -qx '18000|11000|7000|t'
cmp -- "$work/source-state" "$work/restored-state"
pnpm --filter @cms/api exec tsx ../../infrastructure/backup/test-recovery-keys.ts check
for sequence in patient_number_seq visit_number_seq; do
  expected_next=$(db -c "SELECT last_value + is_called::int FROM $sequence")
  actual_next=$(PGUSER=cms_api PGPASSWORD="$(cat "$work/api.password")" db -c "SELECT nextval('$sequence')")
  [[ "$actual_next" == "$expected_next" ]]
done
if [[ ${CMS_RECOVERY_HTTP_SMOKE:-false} == true ]]; then
  env -i PATH="$PATH" NODE_ENV=test CMS_TEST_DATABASE=true MPESA_ENVIRONMENT=disabled \
    CMS_BACKGROUND_JOBS=false CMS_WEB_ORIGIN=http://127.0.0.1:3000 \
    DATABASE_URL="postgresql://cms_api:$(cat "$work/api.password")@127.0.0.1:$PGPORT/$target_database" \
    CMS_MFA_KEY="$CMS_MFA_KEY" CMS_AUTH_EMAIL_OUTBOX_KEY="$CMS_AUTH_EMAIL_OUTBOX_KEY" \
    CMS_RECOVERY_TEST_PASSWORD="$CMS_RECOVERY_TEST_PASSWORD" JWT_SECRET="$(openssl rand -hex 32)" \
    node "$directory/test-restored-api.cjs"
fi
reject 'populated restore target' 'new empty database' "$restore" "$retrieved" "$manifest_hash"
echo "PASS restored records, relationships, constraints, sequence state and runtime privileges, elapsed $(( $(date +%s) - started )) seconds"


node - "$manifest" "$work/receipt.json" "$CMS_DEPLOY_STATE_FILE" <<'NODE'
const fs = require('node:fs');
const [manifestFile, receiptFile, stateFile] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const receipt = {
  schemaVersion: 1, result: 'restore_verified',
  testedBackupId: manifest.backupId, testedCiphertextSha256: manifest.ciphertextSha256,
  sourceEnvironment: manifest.sourceEnvironment, database: manifest.database,
  migrationFingerprint: manifest.migrationFingerprint, gpgRecipientFingerprint: manifest.recipientFingerprint,
  recoveryKeyFingerprint: manifest.recipientFingerprint, verifiedAt: new Date().toISOString(),
  validUntil: new Date(Date.now() + 86_400_000).toISOString(),
};
fs.writeFileSync(receiptFile, JSON.stringify(receipt));
fs.writeFileSync(stateFile, JSON.stringify({
  status: 'active', gitRevision: manifest.applicationRevision,
  database: { migrationFingerprint: manifest.migrationFingerprint },
}));
NODE
gpg_public --output "$work/receipt.sig" --detach-sign "$work/receipt.json"
fingerprint=$(node -p 'require(process.argv[1]).migrationFingerprint' "$manifest")
cat > "$work/prerequisite.env" <<ENV
CMS_BACKUP_DIRECTORY=$CMS_BACKUP_DIRECTORY
CMS_BACKUP_ENVIRONMENT=$CMS_BACKUP_ENVIRONMENT
CMS_BACKUP_MAX_AGE_SECONDS=5400
CMS_BACKUP_VERIFICATION_RECEIPT=$work/receipt.json
CMS_BACKUP_RECEIPT_SIGNATURE=$work/receipt.sig
CMS_BACKUP_RECEIPT_KEYRING=$work/receipt-keyring.gpg
CMS_BACKUP_RECOVERY_KEY_FINGERPRINT=$CMS_BACKUP_GPG_RECIPIENT
CMS_BACKUP_VERIFICATION_MAX_AGE_SECONDS=2678400
CMS_BACKUP_LATEST_MANIFEST=$CMS_BACKUP_DIRECTORY/latest.manifest.json
CMS_BACKUP_BASELINE_MIGRATION_FINGERPRINT=$fingerprint
CMS_PROD_DATABASE=$source_database
ENV
checker="$directory/check-deployment-prerequisite.cjs"
node "$checker" "$work/prerequisite.env" "$CMS_DEPLOY_STATE_FILE"
node "$checker" "$work/prerequisite.env" "$work/uninitialized-release.json"
sed 's/^CMS_BACKUP_ENVIRONMENT=.*/CMS_BACKUP_ENVIRONMENT=other/' "$work/prerequisite.env" > "$work/wrong.env"
reject 'deployment backup environment mismatch' 'intended environment' node "$checker" "$work/wrong.env" "$CMS_DEPLOY_STATE_FILE"
printf '\n' >> "$work/receipt.json"
reject 'deployment backup signature tampering' 'could not be authenticated' node "$checker" "$work/prerequisite.env" "$CMS_DEPLOY_STATE_FILE"
