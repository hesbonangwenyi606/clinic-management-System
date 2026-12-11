#!/usr/bin/env bash
# Synthetic, disposable failure drill for a compiled local API.
set -euo pipefail
umask 077
if (( $# > 1 )) || [[ ${1:-} != '' && "$1" != --dependencies-only ]]; then
  echo 'Usage: verify-dependency-recovery.sh [--dependencies-only]' >&2
  exit 2
fi
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
work=$(mktemp -d)
pg=
pg_paused=false
redis=
api=
cleanup() {
  local status=$?
  if (( status != 0 )); then
    echo 'Synthetic API fixture diagnostics:' >&2
    tail -n 15 "$work/api.log" "$work/migrate.log" >&2 2>/dev/null || true
  fi
  if [[ -n "$api" ]]; then kill "$api" 2>/dev/null || true; wait "$api" 2>/dev/null || true; fi
  if [[ -n "$pg" ]]; then
    if [[ "$pg_paused" == true ]]; then docker unpause "$pg" >/dev/null || true; fi
    docker rm -fv "$pg" >/dev/null || true
  fi
  if [[ -n "$redis" ]]; then docker rm -fv "$redis" >/dev/null || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
port() {
  node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'
}
stamp=$(openssl rand -hex 6)
db="cms_recovery_${stamp}_test"
pg_password=$(openssl rand -hex 32)
export CMS_TEST_DATABASE=true NODE_ENV=test MPESA_ENVIRONMENT=disabled CMS_BACKGROUND_JOBS=false
export SMTP_HOST= SMTP_USER= SMTP_PASSWORD= SMTP_LOCAL_CAPTURE=true
export CMS_API_PORT=$(port) CMS_WEB_ORIGIN=http://localhost:3000
export JWT_SECRET=$(openssl rand -hex 48) CMS_MFA_KEY=$(openssl rand -hex 32)
pg_port=$(port)
redis_port=$(port)
printf 'POSTGRES_USER=cms\nPOSTGRES_PASSWORD=%s\nPOSTGRES_DB=%s\n' "$pg_password" "$db" > "$work/postgres.env"
pg=$(docker run --pull never -d --env-file "$work/postgres.env" -p "127.0.0.1:$pg_port:5432" \
  postgres:16.16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37)
redis=$(docker run --pull never -d -p "127.0.0.1:$redis_port:6379" \
  redis:8.4.4-alpine@sha256:43092204f39bfd5500a4ee6d9a73105ba42157a6af8a80e6a51357400a46984b \
  redis-server --appendonly yes --maxmemory-policy noeviction)
export DATABASE_URL="postgresql://cms:$pg_password@127.0.0.1:$pg_port/$db?schema=public"
export CMS_REDIS_URL="redis://127.0.0.1:$redis_port" CMS_REDIS_NAMESPACE="recovery-$stamp"
unset DATABASE_URL_FILE PGHOST PGPORT PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS CMS_REDIS_URL_FILE

wait_db() {
  for attempt in {1..30}; do
    if PGPASSWORD="$pg_password" PGCONNECT_TIMEOUT=2 psql -XwAt -h 127.0.0.1 -p "$pg_port" -U cms -d "$db" \
      -c 'SELECT current_database()' 2>/dev/null | grep -qx "$db"; then return; fi
    sleep 1
  done
  echo 'Synthetic database did not become ready.' >&2
  return 1
}
expect() {
  local endpoint=$1 expected=$2 status
  for attempt in {1..25}; do
    status=$(curl -s --max-time 4 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$CMS_API_PORT/api/v1/health/$endpoint" || true)
    [[ "$status" == "$expected" ]] && return
    sleep 1
  done
  printf 'Expected health status %s for %s.\n' "$expected" "$endpoint" >&2
  return 1
}
start_api() {
  (cd apps/api && exec node -e '
    require("reflect-metadata");
    const { NestFactory } = require("@nestjs/core");
    const { AppModule } = require("./dist/app.module");
    const { configureApp } = require("./dist/app.setup");
    void NestFactory.create(AppModule).then(instance => {
      const app = configureApp(instance);
      app.enableShutdownHooks();
      return app.listen(Number(process.env.CMS_API_PORT), "127.0.0.1");
    }).catch(() => { console.error("Failed to start the synthetic API."); process.exit(1); });
  ') >"$work/api.log" 2>&1 &
  api=$!
  expect ready 200
}

wait_db
pnpm db:deploy >"$work/migrate.log" 2>&1
start_api
docker exec "$redis" redis-cli SET cms:synthetic:recovery retained | grep -qx OK
docker stop -t 10 "$redis" >/dev/null
expect live 200
expect ready 200
docker start "$redis" >/dev/null
for attempt in {1..20}; do
  if docker exec "$redis" redis-cli GET cms:synthetic:recovery 2>/dev/null | grep -qx retained; then break; fi
  sleep 1
done
docker exec "$redis" redis-cli GET cms:synthetic:recovery | grep -qx retained
expect ready 200
echo 'PASS API liveness and PostgreSQL readiness during Redis restart'
pg_paused=true
docker pause "$pg" >/dev/null
# Checking once prevents a container or network failure from masking an
# unbounded in-flight query behind later retries.
paused_status=$(curl -sS --max-time 4 -o /dev/null -w '%{http_code}' \
  "http://127.0.0.1:$CMS_API_PORT/api/v1/health/ready")
[[ "$paused_status" == 503 ]]
expect live 200
docker unpause "$pg" >/dev/null
pg_paused=false
expect ready 200
echo 'PASS unresponsive PostgreSQL returns 503 within four seconds and recovers after resume'
docker stop -t 10 "$pg" >/dev/null
expect ready 503
expect live 200
# A well-formed unknown callback reference reaches Prisma. With PostgreSQL
# stopped it should exercise the private exception filter before any mutation.
callback_token=$(openssl rand -hex 32)
clinical_canary=$(openssl rand -hex 24)
callback_status=$(curl --silent --show-error --max-time 10 -o "$work/callback.json" -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  --data "{\"patientName\":\"$clinical_canary\",\"clinicalNotes\":\"$clinical_canary\"}" \
  "http://127.0.0.1:$CMS_API_PORT/api/v1/mpesa/callback/$callback_token")
[[ "$callback_status" == 500 ]]
grep -Fq 'The request could not be completed.' "$work/callback.json"
if grep -Fq -e "$pg_password" -e "$callback_token" -e "$clinical_canary" "$work/api.log" "$work/callback.json"; then
  echo 'Synthetic confidential input appeared in Prisma failure diagnostics.' >&2
  exit 1
fi
echo 'PASS Prisma request failure kept PostgreSQL credential, callback token and clinical canary private'
docker start "$pg" >/dev/null
wait_db
PGPASSWORD="$pg_password" psql -XwAt -h 127.0.0.1 -p "$pg_port" -U cms -d "$db" \
  -c 'SELECT count(*) > 0 FROM "_prisma_migrations" WHERE finished_at IS NOT NULL' | grep -qx t
expect ready 200
echo 'PASS PostgreSQL outage degrades readiness and restoration recovers it without API restart'
kill -KILL "$api"
wait "$api" 2>/dev/null || true
api=
expect live 000
start_api
echo 'PASS controlled API termination and restart'
if [[ ${1:-} != --dependencies-only ]]; then
  node apps/api/scripts/verify-worker-recovery.cjs
fi
