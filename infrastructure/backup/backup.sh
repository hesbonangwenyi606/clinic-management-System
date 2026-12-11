#!/usr/bin/env bash
set -euo pipefail
umask 077

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$script_dir/../.." && pwd)
directory=${CMS_BACKUP_DIRECTORY:?Set CMS_BACKUP_DIRECTORY to a protected local backup directory}
database_file=${CMS_BACKUP_DATABASE_URL_FILE:?Set CMS_BACKUP_DATABASE_URL_FILE to the dedicated backup identity URL file}
database=${CMS_EXPECTED_DATABASE:?Set CMS_EXPECTED_DATABASE}
environment=${CMS_BACKUP_ENVIRONMENT:?Set CMS_BACKUP_ENVIRONMENT}
recipient=${CMS_BACKUP_GPG_RECIPIENT:?Set CMS_BACKUP_GPG_RECIPIENT to the exact recovery encryption-key fingerprint}
remote=${CMS_BACKUP_REMOTE:?Set CMS_BACKUP_REMOTE to the approved offsite backup namespace}
revision=${CMS_RELEASE_REVISION:-}
state=${CMS_DEPLOY_STATE_FILE:-/var/lib/clinic-cms/release.json}
deployment_lock=${CMS_DEPLOY_LOCK_FILE:-/var/lock/clinic-cms-deploy.lock}
scratch=${CMS_BACKUP_SCRATCH_DIR:-/dev/shm}
timeout_seconds=${CMS_BACKUP_TIMEOUT_SECONDS:-1800}
minimum_kb=${CMS_BACKUP_MIN_FREE_KB:-1048576}

fail() { echo "$1" >&2; exit 1; }
[[ "$directory" == /* && "$directory" != / && -d "$directory" && ! -L "$directory" ]] ||
  fail 'A private backup directory is required.'
directory=$(realpath -- "$directory")
[[ "$directory" != / && $(stat -c '%a' -- "$directory") == 700 ]] ||
  fail 'The backup directory must have mode 0700.'
[[ "$scratch" == /* && $(stat -f -c '%T' -- "$scratch") == tmpfs ]] ||
  fail 'A protected tmpfs is required for the plaintext archive.'
[[ "$database" =~ ^[a-z][a-z0-9_]{0,62}$ && "$environment" =~ ^[a-z][a-z0-9-]{0,39}$ ]] ||
  fail 'Database and environment must be explicitly named.'
if [[ ${CMS_TEST_DATABASE:-false} == true ]]; then
  [[ "$database" == *_test && "$environment" == synthetic-test ]] ||
    fail 'Synthetic backups require a _test database and synthetic-test environment.'
else
  [[ "$database" != *_test && "$environment" != synthetic-test ]] ||
    fail 'Synthetic backups require CMS_TEST_DATABASE=true.'
fi
recipient=${recipient^^}
[[ "$recipient" =~ ^([A-F0-9]{40}|[A-F0-9]{64})$ ]] || fail 'Use a full recovery key fingerprint.'
[[ "$timeout_seconds" =~ ^[1-9][0-9]{1,3}$ && "$timeout_seconds" -ge 60 && "$timeout_seconds" -le 7200 ]] ||
  fail 'Backup timeout must be between 60 and 7200 seconds.'
[[ "$minimum_kb" =~ ^[1-9][0-9]{0,10}$ ]] || fail 'Minimum free storage setting is invalid.'
[[ "$remote" =~ ^[a-zA-Z0-9_-]+:[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$ && "$remote" != *..* && "$remote" != */ ]] ||
  fail 'Offsite remote must be an explicit named namespace without traversal.'

for destination in "$directory" "$scratch"; do
  available_kb=$(df -Pk -- "$destination" | awk 'NR==2 {print $4}')
  [[ "$available_kb" =~ ^[0-9]+$ && "$available_kb" -ge "$minimum_kb" ]] ||
    fail 'Insufficient free storage for a safe backup.'
done

# This shared lock file is provisioned once for backup and deployment operators.
# A read descriptor is sufficient for flock on the local Linux filesystem.
exec 8<"$deployment_lock"
flock -n -s 8 || fail 'A deployment or recovery operation is active.'
exec 9>"$directory/.backup.lock"
flock -n 9 || fail 'Another backup or retention operation is active.'

stage=
work=$(mktemp -d "$scratch/cms-backup.XXXXXX")
cleanup() {
  rm -rf -- "$work"
  if [[ -n "$stage" ]]; then rm -rf -- "$stage"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
stage=$(mktemp -d "$directory/.backup.XXXXXX")

node "$script_dir/backup-metadata.cjs" connection "$database_file" "$database" "$work" cms_backup > "$work/connection"
mapfile -t connection < "$work/connection"
unset PGPASSWORD PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS
export PGPASSFILE="$work/pgpass" PGHOST="${connection[0]}" PGPORT="${connection[1]}"
export PGDATABASE="${connection[2]}" PGUSER="${connection[3]}" PGSSLMODE="${connection[4]}" PGCONNECT_TIMEOUT=10

pg_query() {
  PGOPTIONS='-c statement_timeout=10000' timeout 20s psql --no-psqlrc --no-password \
    --set ON_ERROR_STOP=1 --tuples-only --no-align "$@" 2>"$work/pg-error" ||
    fail 'PostgreSQL backup connection or metadata query failed.'
}
[[ "$(pg_query --command 'SELECT current_database()')" == "$database" ]] ||
  fail 'Connected to an unexpected source database.'
server_version=$(pg_query --command 'SHOW server_version')
server_version=${server_version%% *}
[[ "$server_version" =~ ^16\.[0-9]+$ ]] || fail 'The backup source must run PostgreSQL 16.'
[[ $(pg_dump --version) == 'pg_dump (PostgreSQL) 16.'* &&
  $(pg_restore --version) == 'pg_restore (PostgreSQL) 16.'* ]] ||
  fail 'PostgreSQL 16 backup clients are required.'
pg_query --file "$script_dir/migration-history.sql" > "$work/history.before"
migration=$(node "$script_dir/backup-metadata.cjs" migration "$work/history.before" "$root/apps/api/prisma/migrations")
if [[ -f "$state" ]]; then
  revision=$(node - "$state" "$migration" <<'NODE'
const state = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'));
if (state.status !== 'active' || state.database?.migrationFingerprint !== process.argv[3])
  process.exit(1);
process.stdout.write(state.gitRevision ?? '');
NODE
) || fail 'The active deployment state is unreadable or incompatible.'
elif [[ ${CMS_TEST_DATABASE:-false} != true && ${CMS_BACKUP_ALLOW_BASELINE:-false} != true ]]; then
  fail 'An active release state is required unless an initial baseline was explicitly approved.'
fi
[[ "$revision" =~ ^([a-f0-9]{40}|[a-f0-9]{64})$ ]] ||
  fail 'An active compatible release or an explicit baseline revision is required.'

started=$(date +%s)
created=$(date -u +%Y-%m-%dT%H:%M:%SZ)
id="$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 6)"
artifact="$stage/$id.dump.gpg"
manifest="$stage/$id.manifest.json"
[[ ! -e "$directory/$id.dump.gpg" && ! -e "$directory/$id.manifest.json" ]] ||
  fail 'Backup identifier collision; retry the operation.'

timeout --kill-after=15s "$timeout_seconds" pg_dump --no-password --format=custom --no-owner --no-acl \
  --lock-wait-timeout=10000 --exclude-schema=cms_observability --file "$work/archive" 2>"$work/pg-error" ||
  fail 'PostgreSQL archive generation failed.'
[[ -s "$work/archive" ]] || fail 'PostgreSQL produced an empty archive.'
timeout 30s pg_restore --list "$work/archive" > "$work/toc" 2>"$work/pg-error" ||
  fail 'PostgreSQL archive index could not be read.'
for relation in _prisma_migrations Patient Visit CareEntry LabOrder RecordAmendment Prescription StockMovement Invoice Payment PaymentReversal Admission AuditLog PrivacyRequest AuthEmailOutbox MpesaAttempt User; do
  grep -Fq -- "TABLE DATA public $relation " "$work/toc" ||
    fail "Required relation data is missing from the archive index: $relation."
done
pg_query --file "$script_dir/migration-history.sql" > "$work/history.after"
cmp -s "$work/history.before" "$work/history.after" ||
  fail 'Migration state changed during the backup.'

timeout --kill-after=15s "$timeout_seconds" gpg --batch --no-auto-check-trustdb --trust-model always \
  --cipher-algo AES256 --force-mdc --output "$artifact" --recipient "$recipient!" --encrypt "$work/archive" \
  2>"$work/gpg-error" || fail 'Backup encryption failed.'
[[ -s "$artifact" ]] || fail 'Encrypted backup artifact is empty.'
rm -f -- "$work/archive"

export CMS_BACKUP_REMOTE="$remote"
"$script_dir/upload-backup.sh" artifact "$artifact"
completed=$(date -u +%Y-%m-%dT%H:%M:%SZ)
node - "$manifest" "$artifact" "$id" "$database" "$environment" "$revision" "$server_version" "$migration" "$recipient" "$created" "$completed" "$remote" "$script_dir" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const [manifest, artifact, backupId, database, sourceEnvironment, applicationRevision,
  postgresVersion, migrationFingerprint, recipientFingerprint, createdAt, completedAt, remote, script] = process.argv.slice(2);
const { size, digest } = require(path.join(script, 'backup-metadata.cjs')).digestFile(artifact);
const name = path.basename(artifact);
const body = {
  schemaVersion: 1, backupId, sourceEnvironment, database, createdAt, completedAt,
  method: 'pg_dump-custom+gpg-public-key', postgresVersion, migrationFingerprint, applicationRevision,
  encryption: 'OpenPGP AES256 with integrity protection', recipientFingerprint, artifact: name,
  artifactBytes: size, ciphertextSha256: digest, offsiteReference: remote + '/' + name,
  archiveVerified: true, status: 'offsite_verified', offsiteVerifiedAt: completedAt,
};
fs.writeFileSync(manifest, JSON.stringify(body, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
NODE
"$script_dir/upload-backup.sh" manifest "$manifest"
node "$script_dir/backup-metadata.cjs" manifest "$artifact" > /dev/null
mv -- "$artifact" "$directory/"
mv -- "$manifest" "$directory/"
ln -s -- "$id.manifest.json" "$stage/latest.manifest.json"
mv -Tf -- "$stage/latest.manifest.json" "$directory/latest.manifest.json"
finished=$(date +%s)
duration=$((finished - started))
source "$script_dir/publish-metrics.sh"
if ! cms_publish_backup_metrics "$finished" "$duration" "$(stat -c '%s' -- "$directory/$id.dump.gpg")"; then
  echo 'Encrypted backup verified; metric publication failed.' >&2
fi
echo "Verified encrypted backup: $id, duration $duration seconds"
