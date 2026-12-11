#!/usr/bin/env bash
# Run the monitoring overlay with mounted build artifacts and synthetic dependencies.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
fixture_image=${CMS_MONITOR_FIXTURE_API_IMAGE:?Set CMS_MONITOR_FIXTURE_API_IMAGE to a local API image with Node and OpenSSL}
test -f apps/api/dist/main.js
test -f apps/api/dist/worker.js
work=$(mktemp -d /tmp/cms13-overlay.XXXXXX)
stamp=$(openssl rand -hex 6)
project="cms13-monitor-$stamp"
export CMS_TEST_DATABASE=true
export CMS_PROD_DATABASE="cms13monitor_${stamp}_test"
export COMPOSE_PROGRESS=plain
port() { node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
prom_port=$(port) grafana_port=$(port) alert_port=$(port)
compose() {
  docker compose --env-file "$work/empty.env" -p "$project" \
    -f compose.prod.yaml -f compose.monitoring.yaml -f "$work/override.yaml" "$@"
}
project_started=false
cleanup() {
  local code=$?
  if [[ "$project_started" != true ]]; then
    rm -rf -- "$work"
    return "$code"
  fi
  if (( code != 0 )); then
    compose ps -a || true
    compose logs --tail=15 postgres-metrics redis-metrics prometheus grafana alertmanager node-exporter api worker || true
  fi
  if ! compose down --volumes --timeout 5 >/dev/null; then
    printf 'Cleanup failed for project %s; fixture files are in %s.\n' "$project" "$work" >&2
    exit 1
  fi
  rm -rf -- "$work"
  return "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
touch "$work/empty.env"
export CMS_SECRET_DIR="$work/secrets" CMS_TLS_DIR="$work/tls" CMS_ACME_DIR="$work/acme"
export CMS_PROMETHEUS_DATA_DIR="$work/prom" CMS_GRAFANA_DATA_DIR="$work/grafana"
export CMS_MONITORING_TEXTFILE_DIR="$work/metrics" CMS_ALERTMANAGER_DATA_DIR="$work/alerts"
export CMS_ALERTMANAGER_CONFIG="$work/alertmanager.yml"
export CMS_PROD_DOMAIN=cms13-monitor.invalid CMS_PROD_ORIGIN=https://cms13-monitor.invalid
export CMS_EDGE_SUBNET="10.221.$(( 20 + RANDOM % 200 )).0/24" CMS_NGINX_EDGE_IP
CMS_NGINX_EDGE_IP="${CMS_EDGE_SUBNET%0/24}5"
export CMS_REDIS_NAMESPACE="fixture-$stamp" CMS_SMTP_HOST=notification-fixture CMS_SMTP_FROM=synthetic@example.invalid
export CMS_GRAFANA_ADMIN_USER=fixture-admin CMS_API_IMAGE="$fixture_image"
export CMS_WEB_IMAGE="$CMS_API_IMAGE"
export CMS_MIGRATE_IMAGE="$CMS_API_IMAGE" CMS_POSTGRES_SHARED_BUFFERS=64MB
mkdir "$work"/{secrets,tls,acme,prom,grafana,metrics,alerts}
chmod 755 "$work/metrics"
for file in postgres_password postgres_metrics_password redis_password redis_metrics_password cms_metrics_token grafana_admin_password alert_webhook_token migrator_password api_password worker_password backup_password jwt_secret cms_mfa_key cms_auth_email_outbox_key smtp_user smtp_password; do
  openssl rand -hex 32 > "$work/secrets/$file"
done
redis_hash=$(tr -d '\n' < "$work/secrets/redis_password" | sha256sum | cut -d ' ' -f 1)
monitor_hash=$(tr -d '\n' < "$work/secrets/redis_metrics_password" | sha256sum | cut -d ' ' -f 1)
printf 'user default off\nuser cms on #%s ~* &* +@all\nuser cms_monitor on #%s -@all +info +ping\n' "$redis_hash" "$monitor_hash" > "$work/secrets/redis_acl"
chmod 644 "$work/secrets/redis_acl" "$work/secrets/redis_password"
printf 'redis://cms:%s@redis:6379\n' "$(cat "$work/secrets/redis_password")" > "$work/secrets/cms_redis_url"
for role in api worker; do
  printf 'postgresql://cms_%s:%s@db:5432/%s?schema=public\n' "$role" "$(cat "$work/secrets/${role}_password")" "$CMS_PROD_DATABASE" > "$work/secrets/${role}_database_url"
done
printf 'postgresql://cms_migrator:%s@db:5432/%s?schema=public\n' "$(cat "$work/secrets/migrator_password")" "$CMS_PROD_DATABASE" > "$work/secrets/migrate_database_url"
cat > "$work/alertmanager.yml" <<'YAML'
route:
  receiver: fixture
receivers:
  - name: fixture
YAML
# The test worker binds metrics to loopback; forward only within its container network.
cat > "$work/worker-metrics-bridge.cjs" <<'JS'
const { fork } = require("node:child_process");
const { createConnection, createServer } = require("node:net");
const { networkInterfaces } = require("node:os");
const worker = fork("/workspace/apps/api/dist/worker.js");
for (const address of Object.values(networkInterfaces()).flat()) {
  if (address.internal || address.family !== "IPv4") continue;
  createServer((source) => {
    const destination = createConnection(9101, "127.0.0.1");
    destination.on("error", () => source.destroy());
    source.on("error", () => destination.destroy());
    source.pipe(destination).pipe(source);
  }).listen(9101, address.address);
}
process.once("SIGTERM", () => worker.kill("SIGTERM"));
worker.once("exit", (code) => process.exit(code ?? 1));
JS
cat > "$work/override.yaml" <<YAML
x-compiled-api: &compiled-api
  - $root/node_modules:/workspace/node_modules:ro
  - $root/apps/api/node_modules:/workspace/apps/api/node_modules:ro
  - $root/apps/api/dist:/workspace/apps/api/dist:ro
  - $root/packages/access:/workspace/packages/access:ro
services:
  prometheus:
    ports: !override ["127.0.0.1:$prom_port:9090"]
  grafana:
    ports: !override ["127.0.0.1:$grafana_port:3000"]
  alertmanager:
    ports: !override ["127.0.0.1:$alert_port:9093"]
  db:
    volumes:
      - $root/apps/api/prisma/production-grants.sql:/fixture/grants.sql:ro
      - $root/infrastructure/postgres:/fixture/postgres:ro
      - $root/infrastructure/monitoring/collectors:/fixture/collectors:ro
      - $work/secrets:/fixture/secrets:ro
  api:
    environment: {NODE_ENV: test, CMS_TEST_DATABASE: 'true'}
    working_dir: /workspace/apps/api
    command: [node, dist/main.js]
    volumes: *compiled-api
  worker:
    command: [node, /fixture/worker-metrics-bridge.cjs]
    environment: {NODE_ENV: test, CMS_TEST_DATABASE: 'true'}
    working_dir: /workspace/apps/api
    volumes:
      - $root/node_modules:/workspace/node_modules:ro
      - $root/apps/api/node_modules:/workspace/apps/api/node_modules:ro
      - $root/apps/api/dist:/workspace/apps/api/dist:ro
      - $root/packages/access:/workspace/packages/access:ro
      - $work/worker-metrics-bridge.cjs:/fixture/worker-metrics-bridge.cjs:ro
  migrate:
    pull_policy: never
    working_dir: /workspace/apps/api
    volumes:
      - $root/node_modules:/workspace/node_modules:ro
      - $root/apps/api/node_modules:/workspace/apps/api/node_modules:ro
      - $root/apps/api/scripts/migrate-production.cjs:/workspace/apps/api/scripts/migrate-production.cjs:ro
      - $root/apps/api/prisma/schema.prisma:/workspace/apps/api/prisma/schema.prisma:ro
      - $root/apps/api/prisma/migrations:/workspace/apps/api/prisma/migrations:ro
      - $root/packages/access:/workspace/packages/access:ro
YAML
compose config --quiet
project_started=true
compose up -d --pull never --wait --wait-timeout 70 db redis
compose exec -T db sh -ec '
  export PGPASSWORD=$(cat /fixture/secrets/postgres_password) PGUSER=cms_db_admin PGHOST=127.0.0.1 CMS_TEST_DATABASE=true CMS_EXPECTED_DATABASE="$POSTGRES_DB"
  test "$(psql -XwAt -d "$POSTGRES_DB" -c "SELECT current_database()")" = "$POSTGRES_DB"
  case "$POSTGRES_DB" in *_test) ;; *) exit 1;; esac
  export CMS_MIGRATOR_PASSWORD_FILE=/fixture/secrets/migrator_password CMS_API_PASSWORD_FILE=/fixture/secrets/api_password CMS_WORKER_PASSWORD_FILE=/fixture/secrets/worker_password CMS_BACKUP_PASSWORD_FILE=/fixture/secrets/backup_password
  sh /fixture/postgres/provision.sh >/dev/null
  export CMS_POSTGRES_MONITOR_PASSWORD=$(cat /fixture/secrets/postgres_metrics_password)
  psql -Xwq -d "$POSTGRES_DB" --set expected_database="$POSTGRES_DB" -f /fixture/collectors/provision-postgres-monitor.sql >/dev/null
'
compose run -T --rm --no-deps -e CMS_TEST_DATABASE=true migrate sh -ec '
  node -e '\''
    const { migrationTarget, verifyMigrationIdentity } = require("./scripts/migrate-production.cjs");
    const { url, database } = migrationTarget();
    verifyMigrationIdentity(url, database).catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  '\''
  export DATABASE_URL=$(cat /run/secrets/database_url)
  node node_modules/prisma/build/index.js migrate deploy
' > "$work/migrate.log" 2>&1 || { tail -15 "$work/migrate.log"; exit 1; }
compose exec -T db sh -ec '
  export PGPASSWORD=$(cat /fixture/secrets/migrator_password)
  psql -Xwq -h 127.0.0.1 -U cms_migrator -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -f /fixture/grants.sql >/dev/null
'
compose up -d --pull never api worker prometheus grafana alertmanager node-exporter postgres-metrics redis-metrics
wait_http() {
  for attempt in {1..25}; do
    if curl -fsS --max-time 3 "$1" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  printf 'Endpoint unavailable: %s\n' "$1" >&2
  return 1
}
wait_http "http://127.0.0.1:$prom_port/-/ready"
wait_http "http://127.0.0.1:$grafana_port/api/health"
wait_http "http://127.0.0.1:$alert_port/-/ready"
[[ $(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$grafana_port/api/search") == 401 ]]
printf 'user = "%s:%s"\n' "$CMS_GRAFANA_ADMIN_USER" "$(cat "$work/secrets/grafana_admin_password")" > "$work/grafana-auth"
dashboard_available() {
  curl -fSs --max-time 5 -K "$work/grafana-auth" "http://127.0.0.1:$grafana_port/api/search" |
    python3 -c 'import json,sys; assert any(row["title"] == "Clinic Operations Overview" for row in json.load(sys.stdin))'
}
for attempt in {1..20}; do
  if dashboard_available 2>/dev/null; then break; fi
  sleep 1
done
dashboard_available
curl -fSs --max-time 5 -K "$work/grafana-auth" "http://127.0.0.1:$grafana_port/api/dashboards/uid/clinic-ops-overview" |
  python3 -c '
import json, sys
panels = json.load(sys.stdin)["dashboard"]["panels"]
queries = {target.get("expr") for panel in panels for target in panel.get("targets", [])}
assert {"cms_backup_last_duration_seconds", "cms_backup_last_artifact_bytes"} <= queries
'
echo 'PASS loopback management interfaces, Grafana authentication and dashboard provisioning'
query() {
  curl -fSs --max-time 4 -G --data-urlencode "query=$1" "http://127.0.0.1:$prom_port/api/v1/query" | python3 -c 'import json,sys; assert any(float(row["value"][1]) > 0 for row in json.load(sys.stdin)["data"]["result"])'
}
wait_query() {
  for attempt in {1..45}; do
    if query "$1" 2>/dev/null; then return 0; fi
    sleep 1
  done
  printf 'Missing Prometheus series: %s\n' "$1" >&2
  return 1
}
wait_query 'count(up == 1) == 4'
wait_query 'cms_postgres_up == 1 and cms_redis_up == 1 and cms_redis_aof_write_ok == 1'
curl -fSs --max-time 5 -K "$work/grafana-auth" -G --data-urlencode 'query=count(up == 1)' "http://127.0.0.1:$grafana_port/api/datasources/proxy/uid/clinic-prometheus/api/v1/query" | python3 -c 'import json,sys; assert json.load(sys.stdin)["data"]["result"][0]["value"][1] == "4"'
compose exec -T api node -e 'fetch("http://127.0.0.1:3001/api/v1/health/metrics").then(r=>{if(r.status!==404)process.exit(1)})'
compose exec -T worker node -e 'fetch("http://127.0.0.1:9101/metrics").then(r=>{if(r.status!==404)process.exit(1)})'
echo 'PASS API, worker and host scrape targets, authenticated datasource proxy, database and Redis metrics'
compose stop node-exporter >/dev/null
wait_query 'count(up{job="host"} == 0) == 1'
compose start node-exporter >/dev/null
wait_query 'count(up{job="host"} == 1) == 1'
echo 'PASS Prometheus reported an unavailable target and detected its recovery'
restart_started_at=$(date +%s)
compose restart prometheus >/dev/null
wait_http "http://127.0.0.1:$prom_port/-/ready"
wait_query "count(timestamp(up == 1) > $restart_started_at) == 4"
compose stop prometheus grafana alertmanager node-exporter postgres-metrics redis-metrics >/dev/null
compose exec -T api node -e 'fetch("http://127.0.0.1:3001/api/v1/health/ready").then(r=>{if(!r.ok)process.exit(1)})'
echo 'PASS Prometheus restart and API readiness without the monitoring stack'
