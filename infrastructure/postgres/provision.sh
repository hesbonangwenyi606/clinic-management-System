#!/bin/sh
# Run from a short-lived provisioning environment with psql and an administrative login.
set -eu

database=${CMS_EXPECTED_DATABASE:?Set CMS_EXPECTED_DATABASE to the dedicated clinic database}
case "$database" in
  postgres|template0|template1|*[!a-z0-9_]*|[!a-z]*)
    echo 'Set CMS_EXPECTED_DATABASE to a dedicated, lowercase database name.' >&2
    exit 1 ;;
esac
case "${CMS_TEST_DATABASE:-false}:$database" in
  true:*_test|false:*) ;;
  *) echo 'Synthetic provisioning requires a database ending in _test.' >&2; exit 1 ;;
esac
if [ "${database%_test}" != "$database" ] && [ "${CMS_TEST_DATABASE:-false}" != true ]; then
  echo 'Set CMS_TEST_DATABASE=true for the disposable test database.' >&2
  exit 1
fi

read_password() {
  secret=$(cat "$1")
  case "$secret" in
    ''|*[!0-9a-f]*) echo 'Provisioning passwords must contain only lowercase hexadecimal digits.' >&2; exit 1 ;;
  esac
  if [ "${#secret}" -lt 64 ] || [ "${#secret}" -gt 128 ]; then
    echo 'Generate each provisioning password independently with openssl rand -hex 32.' >&2
    exit 1
  fi
  printf '%s' "$secret"
}

CMS_MIGRATOR_PASSWORD=$(read_password "${CMS_MIGRATOR_PASSWORD_FILE:?Set CMS_MIGRATOR_PASSWORD_FILE}")
CMS_API_PASSWORD=$(read_password "${CMS_API_PASSWORD_FILE:?Set CMS_API_PASSWORD_FILE}")
CMS_WORKER_PASSWORD=$(read_password "${CMS_WORKER_PASSWORD_FILE:?Set CMS_WORKER_PASSWORD_FILE}")
CMS_BACKUP_PASSWORD=$(read_password "${CMS_BACKUP_PASSWORD_FILE:?Set CMS_BACKUP_PASSWORD_FILE}")
if [ "$CMS_MIGRATOR_PASSWORD" = "$CMS_API_PASSWORD" ] ||
  [ "$CMS_MIGRATOR_PASSWORD" = "$CMS_WORKER_PASSWORD" ] ||
  [ "$CMS_API_PASSWORD" = "$CMS_WORKER_PASSWORD" ] ||
  [ "$CMS_BACKUP_PASSWORD" = "$CMS_MIGRATOR_PASSWORD" ] ||
  [ "$CMS_BACKUP_PASSWORD" = "$CMS_API_PASSWORD" ] ||
  [ "$CMS_BACKUP_PASSWORD" = "$CMS_WORKER_PASSWORD" ]; then
  echo 'Use independent passwords for migration, API, worker and backup identities.' >&2
  exit 1
fi
export CMS_MIGRATOR_PASSWORD CMS_API_PASSWORD CMS_WORKER_PASSWORD CMS_BACKUP_PASSWORD

directory=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
psql --no-psqlrc --no-password --dbname "$database" --quiet \
  --set ON_ERROR_STOP=1 --set VERBOSITY=terse \
  --set "expected_database=$database" --set "legacy_owner=${CMS_LEGACY_OWNER:-}" \
  --file "$directory/provision.sql"
printf '%s\n' 'Dedicated database roles provisioned. Apply migrations and runtime grants before starting the applications.'
