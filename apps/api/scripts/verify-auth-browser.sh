#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
log_dir=$(mktemp -d)
db_password=$(openssl rand -hex 18)
# Refuse to reuse another developer server on either of the application ports.
node - <<'JS'
const net = require('node:net');
for (const port of [3000, 3001]) {
  const server = net.createServer();
  server.once('error', () => {
    console.error('Browser test needs free local port ' + port);
    process.exitCode = 1;
  });
  server.listen(port, () => server.close());
}
JS
run_id=cms-phase4-browser-$$
fixture_port=$(node - <<'JS'
const net = require('node:net');
const server = net.createServer();
server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  process.stdout.write(String(address.port));
  server.close();
});
JS
)
docker run -d --name "$run_id" --tmpfs /var/lib/postgresql/data:rw,size=384m -e POSTGRES_USER=cms -e POSTGRES_PASSWORD="$db_password" -e POSTGRES_DB=cms_integration_test -p 127.0.0.1::5432 postgres:16.16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37
api_pid=
web_pid=
worker_pid=
fixture_pid=
mail_id="$run_id-mail"
redis_id="$run_id-redis"
cleanup() {
  status=$?
  if [[ "$status" -ne 0 ]]; then
    echo 'Synthetic browser fixture logs (sanitized):' >&2
    tail -n 40 "$log_dir"/*.log >&2 2>/dev/null || true
  fi
  if [[ -n "$worker_pid" ]]; then kill -CONT "$worker_pid" 2>/dev/null || true; kill "$worker_pid" 2>/dev/null || true; wait "$worker_pid" 2>/dev/null || true; fi
  if [[ -n "$fixture_pid" ]]; then kill "$fixture_pid" 2>/dev/null || true; wait "$fixture_pid" 2>/dev/null || true; fi
  if [[ -n "$web_pid" ]]; then kill "$web_pid" 2>/dev/null || true; wait "$web_pid" 2>/dev/null || true; fi
  if [[ -n "$api_pid" ]]; then kill "$api_pid" 2>/dev/null || true; wait "$api_pid" 2>/dev/null || true; fi
  docker rm -fv "$run_id" "$mail_id" "$redis_id" >/dev/null 2>&1 || true
  rm -r "$log_dir"
}
trap cleanup EXIT
for attempt in {1..60}; do
  if docker exec "$run_id" pg_isready -h 127.0.0.1 -U cms -d cms_integration_test >/dev/null; then break; fi
  sleep 1
done
docker exec "$run_id" pg_isready -h 127.0.0.1 -U cms -d cms_integration_test
db_port=$(docker port "$run_id" 5432/tcp)
export CMS_TEST_DATABASE=true NODE_ENV=test TURBO_TELEMETRY_DISABLED=1
docker run -d --name "$mail_id" -e MP_DISABLE_VERSION_CHECK=true -p 127.0.0.1::1025 -p 127.0.0.1::8025 axllent/mailpit:v1.34.1@sha256:1c0beb8db617aa61841cfcbb166529a6c246f606059038e3b0bf08d609fbfb3d
smtp_port=$(docker port "$mail_id" 1025/tcp)
inbox_port=$(docker port "$mail_id" 8025/tcp)
docker run -d --name "$redis_id" --tmpfs /data:rw,size=64m -p 127.0.0.1::6379 redis:8.4.4-alpine@sha256:43092204f39bfd5500a4ee6d9a73105ba42157a6af8a80e6a51357400a46984b
redis_port=$(docker port "$redis_id" 6379/tcp)
export CMS_REDIS_URL="redis://127.0.0.1:${redis_port##*:}" CMS_REDIS_NAMESPACE="cms-browser-$run_id" CMS_BACKGROUND_JOBS=true CMS_PAYMENT_SWEEP_MS=5000
for attempt in {1..30}; do
  if docker exec "$redis_id" redis-cli ping 2>/dev/null | grep -qx PONG; then break; fi
  sleep 1
done
docker exec "$redis_id" redis-cli ping | grep -qx PONG
export SMTP_HOST=127.0.0.1 SMTP_PORT="${smtp_port##*:}" SMTP_USER='' SMTP_PASSWORD='' SMTP_FROM=no-reply@clinic.test SMTP_LOCAL_CAPTURE=true SMTP_SECURE=false
export CMS_TEST_INBOX_URL="http://$inbox_port" APP_PUBLIC_URL=http://localhost:3000
export CMS_MFA_KEY=$(openssl rand -hex 32)
export CMS_AUTH_EMAIL_OUTBOX_KEY=$(openssl rand -hex 32)
export MPESA_ENVIRONMENT=sandbox MPESA_CONSULTATION_FEE_KES=100 MPESA_CONSUMER_KEY=synthetic-consumer-key MPESA_CONSUMER_SECRET=synthetic-consumer-secret MPESA_SHORTCODE=174379 MPESA_PASSKEY=synthetic-passkey MPESA_CALLBACK_URL=https://clinic.test.invalid/api/v1/mpesa/callback
export CMS_API_PORT=3001 CMS_WEB_ORIGIN=http://localhost:3000
export JWT_SECRET=$(openssl rand -hex 48)
select_db() {
  [[ "$db_port" == 127.0.0.1:* && "$1" == *_test ]]
  docker exec "$run_id" psql -U cms -d "$1" -Atc 'SELECT current_database()' | grep -Fx "$1"
  export DATABASE_URL="postgresql://cms:$db_password@$db_port/$1?schema=public"
}

select_db cms_integration_test
export CMS_TEST_DARAJA_FIXTURE_URL="http://127.0.0.1:$fixture_port"
export CMS_TEST_DARAJA_TRACE=true
node apps/api/scripts/daraja-browser-fixture.cjs >"$log_dir/daraja.log" 2>&1 &
fixture_pid=$!
for attempt in {1..30}; do
  if curl --silent --max-time 1 "$CMS_TEST_DARAJA_FIXTURE_URL/health" >/dev/null; then break; fi
  kill -0 "$fixture_pid"
  sleep 1
done
curl --silent --show-error --max-time 1 "$CMS_TEST_DARAJA_FIXTURE_URL/health" >/dev/null
export CMS_BOOTSTRAP_ADMIN_EMAIL=browser-admin@example.test CMS_BOOTSTRAP_ADMIN_PASSWORD='Synthetic browser meadow only'
pnpm db:deploy
pnpm db:seed
(cd apps/api && NODE_OPTIONS="--require=$PWD/scripts/daraja-browser-fixture.cjs" exec node -e '
  const { NestFactory } = require("@nestjs/core");
  const { AppModule } = require("./dist/app.module");
  const { configureApp } = require("./dist/app.setup");
  void NestFactory.create(AppModule).then(async (instance) => {
    const app = configureApp(instance);
    app.enableShutdownHooks();
    await app.listen(Number(process.env.CMS_API_PORT), "127.0.0.1");
  });') >"$log_dir/api.log" 2>&1 &
api_pid=$!
(cd apps/api && NODE_OPTIONS="--require=$PWD/scripts/daraja-browser-fixture.cjs" exec node dist/worker.js) >"$log_dir/worker.log" 2>&1 &
worker_pid=$!
(cd apps/web && exec node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000) >"$log_dir/web.log" 2>&1 &
web_pid=$!
for attempt in {1..40}; do
  if curl -fsS http://localhost:3000 >/dev/null 2>&1 && curl -fsS http://localhost:3001/api/v1/health/ready >/dev/null 2>&1; then break; fi
  if ! kill -0 "$worker_pid"; then tail -n 40 "$log_dir/worker.log"; exit 1; fi
  if ! kill -0 "$api_pid" "$web_pid"; then tail -n 15 "$log_dir/api.log" "$log_dir/web.log"; exit 1; fi
  sleep 1
done
export CMS_TEST_EMAIL_WORKER_CONTROL="$log_dir/email-worker-control"
cat >"$CMS_TEST_EMAIL_WORKER_CONTROL" <<'CONTROL'
#!/usr/bin/env bash
set -euo pipefail
case "${1:?pause or resume required}" in
  pause) kill -0 "${CMS_TEST_WORKER_PID:?}"; kill -STOP "$CMS_TEST_WORKER_PID" ;;
  resume) kill -0 "${CMS_TEST_WORKER_PID:?}"; kill -CONT "$CMS_TEST_WORKER_PID" ;;
  *) exit 2 ;;
esac
CONTROL
chmod 700 "$CMS_TEST_EMAIL_WORKER_CONTROL"
export CMS_TEST_WORKER_PID=$worker_pid
set -o pipefail
time node apps/api/scripts/verify-auth-browser.cjs | tee "$log_dir/browser.log"
milestones=$(grep -c '^PASS ' "$log_dir/browser.log")
[[ "$milestones" -eq 50 ]] || { echo "Expected 50 browser milestones, observed $milestones." >&2; exit 1; }
