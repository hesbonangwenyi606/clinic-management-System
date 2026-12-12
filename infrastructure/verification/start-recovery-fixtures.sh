#!/usr/bin/env bash
# This launcher is intended for the isolated operational CI job and local synthetic checks.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
pg=
s3=
cleanup() {
  [[ -z "$pg" ]] || docker rm -fv "$pg" >/dev/null
  [[ -z "$s3" ]] || docker rm -fv "$s3" >/dev/null
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
export CMS_TEST_DATABASE=true PGHOST=127.0.0.1 PGUSER=postgres
export PGPASSWORD="$(openssl rand -hex 32)"
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS
printf 'POSTGRES_PASSWORD=%s\nPOSTGRES_DB=cms13_recovery_source_test\n' "$PGPASSWORD" > "$work/postgres.env"
pg=$(docker run --rm -d --env-file "$work/postgres.env" \
  --tmpfs /var/lib/postgresql/data:rw,size=536870912 -p 127.0.0.1::5432 \
  postgres:16.16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37)
export PGPORT=$(docker port "$pg" 5432/tcp | cut -d: -f2)
access_key=$(openssl rand -hex 16)
secret_key=$(openssl rand -hex 24)
printf 'MINIO_UPDATE=off\nMINIO_ROOT_USER=%s\nMINIO_ROOT_PASSWORD=%s\n' "$access_key" "$secret_key" > "$work/s3.env"
# Silo RELEASE.2026-12-07T07-00-00Z for the disposable S3 fixture.
s3=$(docker run --rm -d --env-file "$work/s3.env" \
  --tmpfs /data:rw,size=268435456 -p 127.0.0.1::9000 \
  pgsty/silo@sha256:03a0c8c46c8d171499b7a7765aaea4e868b1efa6c2706b792f863ceffcf3a293 server /data)
s3_port=$(docker port "$s3" 9000/tcp | cut -d: -f2)
export RCLONE_CONFIG="$work/rclone.conf" CMS_BACKUP_REMOTE=synthetic:cms13-recovery/backup
printf '[synthetic]\ntype = s3\nprovider = Minio\naccess_key_id = %s\nsecret_access_key = %s\nendpoint = http://127.0.0.1:%s\n' \
  "$access_key" "$secret_key" "$s3_port" > "$RCLONE_CONFIG"
for attempt in {1..30}; do
  if psql -XwAt -d cms13_recovery_source_test -c 'SELECT current_database()' 2>/dev/null |
    grep -qx cms13_recovery_source_test &&
    docker exec "$s3" silo healthcheck ready >/dev/null 2>&1; then
    exec_status=0
    bash "$root/infrastructure/backup/rehearse.sh" || exec_status=$?
    exit "$exec_status"
  fi
  sleep 1
done
echo 'Synthetic PostgreSQL or S3 fixtures did not become ready.' >&2
exit 1
