#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$root"
if [[ ${_CMS_HTTPS_FIXTURE_CLEAN:-} != true ]]; then
  exec env -i PATH="$PATH" CMS_TEST_FRONTEND_AXE_PATH="${CMS_TEST_FRONTEND_AXE_PATH:-}" _CMS_HTTPS_FIXTURE_CLEAN=true bash "$root/infrastructure/verification/verify-https-release.sh" "$@"
fi
recovery_only=false
if [[ ${1:-} == --recovery-only ]]; then
  recovery_only=true
  shift
fi
if [[ $# != 3 ]]; then
  echo 'Usage: verify-https-release.sh [--recovery-only] API_IMAGE@sha256:DIGEST WEB_IMAGE@sha256:DIGEST MIGRATION_IMAGE@sha256:DIGEST' >&2
  exit 2
fi
revision=
for image in "$@"; do
  [[ "$image" =~ ^[a-z0-9][a-z0-9._/-]*@sha256:[a-f0-9]{64}$ ]] || {
    echo 'Each input must be an immutable local image reference.' >&2
    exit 2
  }
  image_revision=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$image")
  [[ "$image_revision" =~ ^[a-f0-9]{40}$ && ( -z "$revision" || "$revision" == "$image_revision" ) ]] || {
    echo 'The images must carry the same full source revision label.' >&2
    exit 2
  }
  revision=$image_revision
done
export CMS_TEST_RELEASE_REVISION="$revision"
export CMS_API_IMAGE=$1 CMS_WEB_IMAGE=$2 CMS_MIGRATE_IMAGE=$3
work=$(mktemp -d /tmp/cms13-https.XXXXXX)
stamp=$(openssl rand -hex 6)
export CMS_TEST_DATABASE=true CMS_PROD_DATABASE="cms13https_${stamp}_test"
export CMS_VERIFY_PROJECT="cms13-test-$stamp" CMS_VERIFY_WORK="$work" CMS_VERIFY_ROOT="$root"
port() { node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
export CMS_VERIFY_HTTP_PORT=$(port) CMS_VERIFY_HTTPS_PORT=$(port)
export CMS_VERIFY_INBOX_PORT=$(port) CMS_VERIFY_DARAJA_PORT=$(port)
export CMS_PROD_DOMAIN=localhost CMS_PROD_ORIGIN="https://localhost:$CMS_VERIFY_HTTPS_PORT"
export CMS_SECRET_DIR="$work/secrets" CMS_TLS_DIR="$work/tls" CMS_ACME_DIR="$work/acme"
export CMS_EDGE_SUBNET="10.223.$(( 20 + RANDOM % 200 )).0/24"
export CMS_NGINX_EDGE_IP="${CMS_EDGE_SUBNET%0/24}5"
export CMS_REDIS_NAMESPACE="phase13-https-$stamp" CMS_SMTP_HOST=mailpit CMS_SMTP_FROM=synthetic@example.invalid CMS_POSTGRES_SHARED_BUFFERS=64MB
export CMS_VERIFY_COMPOSE="$work/compose"
mkdir -m 755 "$work"/{tls,acme}
mkdir "$work/secrets"
cat > "$CMS_VERIFY_COMPOSE" <<'WRAP'
#!/usr/bin/env bash
exec docker compose --env-file "${CMS_VERIFY_ENV_FILE:-$CMS_VERIFY_WORK/empty.env}" -p "$CMS_VERIFY_PROJECT" -f "$CMS_VERIFY_ROOT/compose.prod.yaml" -f "$CMS_VERIFY_ROOT/infrastructure/verification/compose.https-fixtures.yaml" -f "$CMS_VERIFY_WORK/override.yaml" "$@"
WRAP
chmod 700 "$CMS_VERIFY_COMPOSE"
touch "$work/empty.env"
compose() { "$CMS_VERIFY_COMPOSE" "$@"; }
started=false
cleanup() {
  local status=$?
  if ((status)); then
    echo "Synthetic HTTPS rehearsal failed (status $status)." >&2
    if [[ "$started" == true ]]; then compose ps -a || true; fi
  fi
  if [[ "$started" == true ]] && ! compose down --volumes --timeout 8 >/dev/null 2>&1; then
    printf 'Cleanup failed for disposable project %s. Fixture directory: %s\n' "$CMS_VERIFY_PROJECT" "$work" >&2
    exit 1
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
for file in postgres_password redis_password migrator_password api_password worker_password backup_password jwt_secret cms_mfa_key cms_auth_email_outbox_key; do
  openssl rand -hex 32 > "$CMS_SECRET_DIR/$file"
done
: > "$CMS_SECRET_DIR/smtp_user"
: > "$CMS_SECRET_DIR/smtp_password"
printf 'phase13-admin-%s@example.test\n' "$stamp" > "$CMS_SECRET_DIR/bootstrap_email"
printf 'A9!Proof-of-rec0very-%s\n' "$stamp" > "$CMS_SECRET_DIR/bootstrap_password"
redis_hash=$(tr -d '\n' < "$CMS_SECRET_DIR/redis_password" | sha256sum | cut -d ' ' -f 1)
printf 'user default off\nuser cms on #%s ~* &* +@all\n' "$redis_hash" > "$CMS_SECRET_DIR/redis_acl"
chmod 644 "$CMS_SECRET_DIR/redis_acl" "$CMS_SECRET_DIR/redis_password"
printf 'redis://cms:%s@redis:6379\n' "$(cat "$CMS_SECRET_DIR/redis_password")" > "$CMS_SECRET_DIR/cms_redis_url"
for role in api worker migrate; do
  login=$role
  [[ "$role" != migrate ]] || login=migrator
  printf 'postgresql://cms_%s:%s@db:5432/%s?schema=public\n' "$login" "$(cat "$CMS_SECRET_DIR/${login}_password")" "$CMS_PROD_DATABASE" > "$CMS_SECRET_DIR/${role}_database_url"
done
# Trust a unique fixture certificate explicitly. Its private key is isolated to this project.
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 -subj /CN=localhost \
  -addext subjectAltName=DNS:localhost -keyout "$CMS_TLS_DIR/privkey.pem" -out "$CMS_TLS_DIR/fullchain.pem" 2>/dev/null
chown 101:101 "$CMS_TLS_DIR/privkey.pem" 2>/dev/null || {
  docker run --pull never --rm --network none --user 0:0 -v "$CMS_TLS_DIR:/tls" --entrypoint chown "$CMS_API_IMAGE" 101:101 /tls/privkey.pem
}
chmod 644 "$CMS_TLS_DIR/fullchain.pem"
cat > "$work/override.yaml" <<YAML
services:
  db:
    environment:
      CMS_TEST_DATABASE: 'true'
      CMS_EXPECTED_DATABASE: $CMS_PROD_DATABASE
    volumes:
      - $root/infrastructure/postgres:/fixture/postgres:ro
      - $CMS_SECRET_DIR:/fixture/secrets:ro
YAML
compose config --quiet
started=true
compose up -d --pull never --no-build --wait --wait-timeout 75 db redis
compose exec -T db sh -ec '
  export PGUSER=$POSTGRES_USER PGPASSWORD=$(cat /run/secrets/postgres_password)
  case "$POSTGRES_DB" in *_test) ;; *) exit 1 ;; esac
  test "$(psql -XwAt -d "$POSTGRES_DB" -c "select current_database()")" = "$POSTGRES_DB"
  test "$(psql -XwAt -d "$POSTGRES_DB" -c "$1")" = t
  export CMS_MIGRATOR_PASSWORD_FILE=/fixture/secrets/migrator_password CMS_API_PASSWORD_FILE=/fixture/secrets/api_password CMS_WORKER_PASSWORD_FILE=/fixture/secrets/worker_password CMS_BACKUP_PASSWORD_FILE=/fixture/secrets/backup_password
  sh /fixture/postgres/provision.sh
' sh "SELECT NOT EXISTS (SELECT FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg_%') AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace) AND NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace) AND NOT EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace)"
compose run --pull never --rm --no-deps migrate
compose exec -T db sh -ec '
  export PGHOST=127.0.0.1 CMS_API_PASSWORD_FILE=/fixture/secrets/api_password CMS_WORKER_PASSWORD_FILE=/fixture/secrets/worker_password CMS_BACKUP_PASSWORD_FILE=/fixture/secrets/backup_password
  sh /fixture/postgres/verify-runtime.sh
'
compose run --pull never --rm --no-deps bootstrap
compose up -d --pull never --no-build --wait --wait-timeout 90 mailpit daraja-fixture
compose up -d --pull never --wait --wait-timeout 120 nginx web api worker
export CMS_VERIFY_CA_FILE="$CMS_TLS_DIR/fullchain.pem" NODE_EXTRA_CA_CERTS="$CMS_TLS_DIR/fullchain.pem"
export CMS_TEST_CHROMIUM="$work/chromium"
openssl x509 -in "$CMS_VERIFY_CA_FILE" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64 -A > "$work/spki"
cat > "$CMS_TEST_CHROMIUM" <<WRAP
#!/usr/bin/env bash
exec /usr/bin/chromium --ignore-certificate-errors-spki-list=$(cat "$work/spki") "\$@"
WRAP
chmod 700 "$CMS_TEST_CHROMIUM"
export CMS_TEST_WEB_URL="$CMS_PROD_ORIGIN" CMS_TEST_API_URL="$CMS_PROD_ORIGIN"
export CMS_TEST_INBOX_URL="http://127.0.0.1:$CMS_VERIFY_INBOX_PORT"
export CMS_TEST_DARAJA_FIXTURE_URL="http://127.0.0.1:$CMS_VERIFY_DARAJA_PORT"
export SMTP_LOCAL_CAPTURE=true CMS_BACKGROUND_JOBS=true DATABASE_URL="postgresql://fixture@db/$CMS_PROD_DATABASE"
export CMS_BOOTSTRAP_ADMIN_EMAIL=$(cat "$CMS_SECRET_DIR/bootstrap_email")
export CMS_BOOTSTRAP_ADMIN_PASSWORD=$(cat "$CMS_SECRET_DIR/bootstrap_password")
export CMS_TEST_EMAIL_WORKER_CONTROL="$work/worker-control"
cat > "$CMS_TEST_EMAIL_WORKER_CONTROL" <<'WRAP'
#!/usr/bin/env bash
set -eu
case "$1" in
  stop|pause) exec "$CMS_VERIFY_COMPOSE" stop -t 30 worker ;;
  start|resume) exec "$CMS_VERIFY_COMPOSE" start worker ;;
  *) exit 2 ;;
esac
WRAP
chmod 700 "$CMS_TEST_EMAIL_WORKER_CONTROL"
browser_status=0
edge_status=0
if [[ "$recovery_only" == false ]]; then
  node apps/api/scripts/verify-auth-browser.cjs >"$work/browser.log" 2>&1 || browser_status=$?
  if [[ -n "${CMS_TEST_FRONTEND_AXE_PATH:-}" ]]; then
    grep '^CMS_FRONTEND_PROFILE ' "$work/browser.log" || true
  fi
  milestones=$(awk '/^PASS / {count++} END {print count+0}' "$work/browser.log")
  printf 'Chromium browser milestones passed: %s of 50\n' "$milestones"
  if (( browser_status != 0 || milestones != 50 )); then
    echo 'The browser verifier did not complete all required milestones.' >&2
    browser_status=1
  fi
  bash infrastructure/verification/verify-edge.sh || edge_status=$?
fi
compose exec -T web node -e '
  fetch("http://127.0.0.1:3000/").then(response => {
    if (!response.ok || response.headers.has("x-powered-by") || !response.headers.get("content-security-policy")?.includes("frame-ancestors")) process.exit(1);
  }).catch(() => process.exit(1));
'
echo 'PASS production web runtime configuration headers'
if [[ "$recovery_only" == true ]]; then
  bash infrastructure/verification/check-release-runtime-failures.sh
fi
state() {
  compose exec -T db sh -ec '
    export PGUSER=$POSTGRES_USER PGPASSWORD=$(cat /run/secrets/postgres_password)
    psql -XwAt -d "$POSTGRES_DB" -c "$1"
  ' sh 'SELECT (SELECT count(*) FROM "_prisma_migrations"), (SELECT count(*) FROM "User")'
}
before=$(state)
containers=$(compose ps -q db redis api worker web nginx | sort)
compose stop nginx web api worker
compose stop db redis
bash infrastructure/verification/check-recorded-release.sh
[[ "$(state)" == "$before" && "$(compose ps -q db redis api worker web nginx | sort)" == "$containers" ]]
curl -sfS --max-time 5 --cacert "$CMS_VERIFY_CA_FILE" "$CMS_PROD_ORIGIN/api/v1/health/ready" >/dev/null
echo 'PASS ordered service stop/start preserved container identities, migration records and accounts'
((browser_status == 0 && edge_status == 0))
