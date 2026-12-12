#!/usr/bin/env bash
# Disposable, single-host PostgreSQL and API benchmark. Requires local Docker and a compiled API.
set -euo pipefail
umask 077
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$root"
if [[ ${_CMS_PERF_CLEAN:-} != true ]]; then
  exec env -i PATH="$PATH" _CMS_PERF_CLEAN=true \
    CMS_BENCH_HTTP_STAGES="${CMS_BENCH_HTTP_STAGES:-5,10}" \
    CMS_BENCH_SECONDS="${CMS_BENCH_SECONDS:-3}" \
    CMS_BENCH_HTTP_PERIOD_MS="${CMS_BENCH_HTTP_PERIOD_MS:-500}" \
    bash "$root/infrastructure/performance/run-local-benchmarks.sh" "$@"
fi
case "${1:-small}" in
  small) patients=1000 visits=5000 audits=10000 stocks=250 ;;
  medium) patients=10000 visits=50000 audits=100000 stocks=2500 ;;
  *) echo 'Usage: run-local-benchmarks.sh [small|medium] [scenario|plans]' >&2; exit 2 ;;
esac
scenarios=(clinic-read-mix directory search visits chart laboratory pharmacy beds financial flow audit)
if [[ $# -eq 2 ]]; then
  case "$2" in
    clinic-read-mix|directory|search|visits|chart|laboratory|pharmacy|beds|financial|flow|audit|plans)
      scenarios=("$2") ;;
    *) echo 'Unknown synthetic benchmark scenario.' >&2; exit 2 ;;
  esac
fi
[[ $# -le 2 && -f apps/api/dist/app.module.js ]] || {
  echo 'Build the API before running the synthetic benchmark.' >&2
  exit 2
}
[[ $(node -v) == "v$(cat .node-version)" && $(pnpm --version) == "$(node -p "require('./package.json').packageManager.split('@')[1]")" ]]
[[ $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix://* ]] || {
  echo 'The benchmark requires a local Docker UNIX socket.' >&2
  exit 2
}
work=$(mktemp -d)
stamp=$(openssl rand -hex 6)
db="cms_perf_${stamp}_test"
password=$(openssl rand -hex 32)
pg=
api=
cleanup() {
  local status=$?
  if [[ -n "$api" ]]; then kill "$api" 2>/dev/null || true; wait "$api" 2>/dev/null || true; fi
  if [[ -n "$pg" ]]; then
    if ! docker rm -fv "$pg" >/dev/null; then status=1; fi
  fi
  if (( status )); then
    echo "Synthetic performance fixture stopped with status $status." >&2
  fi
  rm -rf -- "$work"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
printf 'POSTGRES_USER=cms\nPOSTGRES_PASSWORD=%s\nPOSTGRES_DB=%s\n' "$password" "$db" >"$work/postgres.env"
pg=$(docker run --pull never -d --memory 448m --memory-swap 640m --cpus 1.5 \
  --label "cms.performance=$stamp" --env-file "$work/postgres.env" -p 127.0.0.1::5432 \
  postgres:16.16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37 \
  -c max_connections=40 -c shared_buffers=64MB)
pg_port=$(docker port "$pg" 5432/tcp | cut -d: -f2)
export CMS_TEST_DATABASE=true NODE_ENV=test MPESA_ENVIRONMENT=disabled CMS_BACKGROUND_JOBS=false
export SMTP_HOST= SMTP_USER= SMTP_PASSWORD= SMTP_LOCAL_CAPTURE=true
export DATABASE_URL="postgresql://cms:$password@127.0.0.1:$pg_port/$db?schema=public&connection_limit=8"
query() {
  PGPASSWORD="$password" PGCONNECT_TIMEOUT=2 psql -XwAt -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -p "$pg_port" -U cms -d "$db" "$@"
}
for attempt in {1..30}; do
  if [[ $(query -c 'SELECT current_database()' 2>/dev/null) == "$db" ]]; then break; fi
  sleep 1
done
[[ "$(query -c 'SELECT current_database()')" == "$db" ]]
pnpm db:deploy >"$work/migration.log" 2>&1
query -v "patients=$patients" -v "visits=$visits" -v "audits=$audits" -v "stocks=$stocks" \
  -f apps/api/scripts/performance/seed.sql >"$work/seed.log" 2>&1
query -c 'SELECT json_build_object('\''databaseBytes'\'', pg_database_size(current_database()), '\''migrations'\'', (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL), '\''patients'\'', (SELECT count(*) FROM "Patient"), '\''visits'\'', (SELECT count(*) FROM "Visit"), '\''careEntries'\'', (SELECT count(*) FROM "CareEntry"), '\''prescriptions'\'', (SELECT count(*) FROM "Prescription"), '\''invoices'\'', (SELECT count(*) FROM "Invoice"), '\''payments'\'', (SELECT count(*) FROM "Payment"), '\''auditEvents'\'', (SELECT count(*) FROM "AuditLog"))'
if [[ ${2:-} == plans ]]; then
  query -f infrastructure/performance/report-query-plans.sql
  exit
fi
CMS_BENCH_CONCURRENCY=5 CMS_BENCH_SECONDS=5 \
  pnpm --filter @cms/api exec node --require tsx/cjs scripts/performance/report-benchmark.cjs

export JWT_SECRET=$(openssl rand -hex 48)
export CMS_MFA_KEY=$(openssl rand -hex 32)
export CMS_WEB_ORIGIN=http://127.0.0.1:3000
# This fixture supplies an already-enrolled reviewer and a pre-issued session
# to measure request handling without timing login, hashing or MFA.
query -c 'UPDATE "User" SET "mfaEnrolledAt"=now() WHERE email='\''performance@example.test'\''' >/dev/null
port_file="$work/api-port"
(cd apps/api && exec node - "$port_file" <<'NODE'
require('reflect-metadata');
const { writeFileSync } = require('node:fs');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('./dist/app.module');
const { configureApp } = require('./dist/app.setup');
(async () => {
  const app = configureApp(await NestFactory.create(AppModule, { abortOnError: false }));
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  writeFileSync(process.argv[2], String(app.getHttpServer().address().port));
})().catch(() => { console.error('Synthetic API failed to start.'); process.exitCode = 1; });
NODE
) >"$work/api.log" 2>&1 &
api=$!
for attempt in {1..30}; do
  if [[ -s "$port_file" ]]; then break; fi
  kill -0 "$api"
  sleep 1
done
export CMS_BENCH_API_ORIGIN="http://127.0.0.1:$(cat "$port_file")"
export CMS_BENCH_SESSION_COOKIE=$(cd apps/api && node - <<'NODE'
const { createHash } = require('node:crypto');
const { JwtService } = require('@nestjs/jwt');
const hash = createHash('md5').update('actor1').digest('hex');
const sub = hash.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
const session = new JwtService({ secret: process.env.JWT_SECRET });
process.stdout.write('cms_session=' + session.sign({ sub, mfa: true, sessionVersion: 0 }, { expiresIn: '15m' }));
NODE
)
export CMS_BENCH_RECORD_ID=$(query -c 'SELECT id FROM "Visit" ORDER BY "arrivedAt" ASC LIMIT 1')
benchmark_status=0
for scenario in "${scenarios[@]}"; do
  if ! CMS_BENCH_HTTP_SCENARIO="$scenario" \
    node apps/api/scripts/performance/http-benchmark.cjs; then
    printf 'Synthetic HTTP benchmark failed for %s.\n' "$scenario" >&2
    benchmark_status=1
  fi
done
exit "$benchmark_status"
