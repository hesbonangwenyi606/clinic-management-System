#!/usr/bin/env bash
set -euo pipefail
umask 077

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../backup" && pwd)
root=$(cd -- "$script_dir/../.." && pwd)
artifact=${1:?Usage: restore-test.sh <encrypted.dump.gpg> <trusted-manifest-sha256>}
trusted_digest=${2:?Provide the manifest SHA-256 from trusted storage or the recovery custodian}
url_file=${CMS_RESTORE_TEST_DATABASE_URL_FILE:?Set a protected disposable target URL file}
database=${CMS_RESTORE_CONFIRM_DATABASE:?Set the exact disposable target database name}
data_mount=${CMS_RESTORE_DATA_MOUNT:?Set the verified PostgreSQL data filesystem mount}
scratch=${CMS_BACKUP_SCRATCH_DIR:-/dev/shm}
deployment_lock=${CMS_DEPLOY_LOCK_FILE:-/var/lock/clinic-cms-deploy.lock}
fail() { echo "$1" >&2; exit 1; }

[[ ${CMS_TEST_DATABASE:-false} == true && "$database" =~ ^[a-z][a-z0-9_]{0,57}_test$ ]] ||
  fail 'Restore rehearsal requires CMS_TEST_DATABASE=true and an explicitly confirmed _test database.'
[[ "$data_mount" == /* && -d "$data_mount" ]] || fail 'Restore data filesystem path is required.'
[[ "$scratch" == /* && $(stat -f -c '%T' -- "$scratch") == tmpfs ]] ||
  fail 'A protected tmpfs is required for decrypted backup data.'
minimum_kb=${CMS_RESTORE_TARGET_MIN_FREE_KB:-1048576}
[[ "$minimum_kb" =~ ^[1-9][0-9]{0,10}$ ]] || fail 'Restore target free-space threshold is invalid.'
available_kb=$(df -Pk -- "$data_mount" | awk 'NR==2 {print $4}')
(( available_kb >= minimum_kb )) || fail 'Insufficient verified PostgreSQL target disk capacity.'

exec 8<"$deployment_lock"
flock -n -x 8 || fail 'A deployment, backup or other recovery operation is active.'
work=$(mktemp -d "$scratch/cms-restore.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
node "$script_dir/backup-metadata.cjs" connection "$url_file" "$database" "$work" > "$work/connection"
mapfile -t connection < "$work/connection"
[[ "${connection[0]}" == 127.0.0.1 || "${connection[0]}" == ::1 ]] ||
  fail 'The synthetic restore database must be on loopback.'
[[ $(pg_restore --version) == 'pg_restore (PostgreSQL) 16.'* ]] ||
  fail 'The PostgreSQL 16 restore client is required.'
unset PGPASSWORD PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS
export PGPASSFILE="$work/pgpass" PGHOST="${connection[0]}" PGPORT="${connection[1]}"
export PGDATABASE="${connection[2]}" PGUSER="${connection[3]}" PGSSLMODE="${connection[4]}" PGCONNECT_TIMEOUT=10

pg_query() {
  PGOPTIONS='-c statement_timeout=10000' timeout 20s psql --no-psqlrc --no-password \
    --set ON_ERROR_STOP=1 --tuples-only --no-align "$@" 2>"$work/pg-error" ||
    fail 'PostgreSQL restore target connection or validation query failed.'
}
[[ "$(pg_query --command 'SELECT current_database()')" == "$database" ]] ||
  fail 'Connected to an unexpected restore target.'
[[ "$(pg_query --command "SELECT current_setting('server_version_num')::integer / 10000")" == 16 ]] ||
  fail 'The restore target must run PostgreSQL 16.'
empty_query="SELECT NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg\\_%') AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace) AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace) AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typnamespace='public'::regnamespace) AND NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname <> 'plpgsql') AND NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend');"
[[ "$(pg_query --command "$empty_query")" == t ]] || fail 'Restore target must be a new empty database with no other clients.'

source "$script_dir/verify-library.sh"
started=$(date +%s)
cms_verify_archive "$artifact" "${artifact%.dump.gpg}.manifest.json" "$trusted_digest" "$work"
metadata="$work/validated.json"
expected_migration=$(node - "$metadata" <<'NODE'
const manifest = require(process.argv[2]);
if (!manifest.postgresVersion.startsWith('16.') ||
    manifest.sourceEnvironment !== 'synthetic-test' || !manifest.database.endsWith('_test'))
  process.exit(1);
process.stdout.write(manifest.migrationFingerprint);
NODE
) || fail 'The archive must come from a synthetic PostgreSQL 16 test environment.'
[[ "$(node "$script_dir/backup-metadata.cjs" migration - "$root/apps/api/prisma/migrations")" == "$expected_migration" ]] ||
  fail 'Restore manifest does not match the checked-out release migrations.'
[[ "$(pg_query --command "$empty_query")" == t ]] || fail 'Restore target changed during verification.'

# A failed archive command rolls back the entire restore. Grants and ownership are
# applied later using the existing provisioning and release grants procedures.
timeout --kill-after=15s 45m pg_restore --no-password --no-owner --no-acl \
  --exit-on-error --single-transaction --dbname "$PGDATABASE" "$work/restore.dump" \
  2>"$work/pg-error" || fail 'PostgreSQL archive restore failed.'
pg_query --file "$script_dir/migration-history.sql" > "$work/restored-history"
actual_migration=$(node "$script_dir/backup-metadata.cjs" migration "$work/restored-history" "$root/apps/api/prisma/migrations")
[[ "$actual_migration" == "$expected_migration" ]] ||
  fail 'The restored database differs from the approved migration fingerprint.'
echo "Archive and migration history restored into $database in $(( $(date +%s) - started )) seconds. Apply and verify release privileges before starting any application."
