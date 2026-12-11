#!/usr/bin/env bash
# Run failure cases against the isolated fixture created by verify-https-release.sh.
set -euo pipefail
[[ ${CMS_TEST_DATABASE:-} == true && ${CMS_PROD_DATABASE:-} =~ ^cms13https_([a-f0-9]{12})_test$ ]]
[[ ${CMS_VERIFY_PROJECT:-} == "cms13-test-${BASH_REMATCH[1]}" ]]
fixture_compose=${CMS_VERIFY_COMPOSE:?}
work=${CMS_VERIFY_WORK:?}
log="$work/failure-probe.log"
canary=$(openssl rand -hex 24)
db=$("$fixture_compose" ps -q db)
[[ "$db" =~ ^[a-f0-9]{64}$ ]]
trap 'docker unpause "$db" >/dev/null 2>&1 || true' EXIT
source "$CMS_VERIFY_ROOT/infrastructure/deployment/lock.sh"
source "$CMS_VERIFY_ROOT/infrastructure/deployment/apply-release-runtime.sh"
cms_acquire_deployment_lock "$work/runtime-stage.lock"
if flock -n "$work/runtime-stage.lock" true; then
  echo 'A second process unexpectedly acquired the release lock.' >&2
  exit 1
fi
state() {
  "$fixture_compose" exec -T db sh -ec '
    export PGUSER=$POSTGRES_USER PGPASSWORD=$(cat /run/secrets/postgres_password)
    psql -XwAt -d "$POSTGRES_DB" -c "$1"
  ' sh 'SELECT (SELECT count(*) FROM "_prisma_migrations"), (SELECT count(*) FROM "User"), (SELECT count(*) FROM "Patient"), (SELECT count(*) FROM "Payment"), (SELECT count(*) FROM "AuditLog")'
}
initial_state=$(state)
write_state() { printf '%s\n' "$1" >>"$work/runtime-states"; }
fixture_step() {
  if [[ "$*" == '--profile maintenance run --rm migrate' ]]; then
    echo migration >>"$work/runtime-steps"
    case "$injection" in
      migration) "$fixture_compose" run --pull never --rm --no-deps -e "CMS_EXPECTED_DATABASE=invalid_$canary" migrate ;;
      schema) "$fixture_compose" run --pull never --rm --no-deps -v "$work/failing-schema.prisma:/app/prisma/schema.prisma:ro" migrate ;;
      grants) "$fixture_compose" run --pull never --rm --no-deps -v "$work/failing-grants.sql:/app/prisma/production-grants.sql:ro" migrate ;;
      *) return 2 ;;
    esac
  elif [[ "$*" == 'up -d nginx db redis web api worker' ]]; then
    "$fixture_compose" up -d --pull never --no-build --wait --wait-timeout 90 nginx db redis web api worker
  else
    "$fixture_compose" "$@"
  fi
}
verify_release_smoke() {
  if [[ "$injection" == smoke ]]; then
    # Exercise a real HTTP response that fails the release health predicate.
    curl --fail --silent --max-time 5 --cacert "$CMS_VERIFY_CA_FILE" \
      "$CMS_PROD_ORIGIN/api/v1/health/missing" >/dev/null
  else
    curl --fail --silent --max-time 5 --cacert "$CMS_VERIFY_CA_FILE" \
      "$CMS_PROD_ORIGIN/api/v1/health/ready" >/dev/null
  fi
}
compose=(fixture_step)


expect_failure() {
  local diagnostic=$1
  shift
  if timeout 45 "$@" >"$log" 2>&1; then
    echo 'A synthetic runtime failure unexpectedly succeeded.' >&2
    return 1
  fi
  grep -Fq "$diagnostic" "$log" || {
    echo "Expected sanitized failure: $diagnostic" >&2
    return 1
  }
  if grep -Fq "$canary" "$log"; then
    echo 'Synthetic confidential canary appeared in a command log.' >&2
    return 1
  fi
}

# Use the existing migration identity guard, followed by the real grants
# command with a disposable SQL failure mounted in place of its release file.
printf '%s\n' "invalid Prisma schema $canary" >"$work/failing-schema.prisma"
printf '%s\n' "SELECT 1/0 /* $canary */;" >"$work/failing-grants.sql"
chmod 644 "$work/failing-schema.prisma" "$work/failing-grants.sql"
operation=deploy
for injection in migration schema grants; do
  : >"$work/runtime-states"
  if cms_apply_release_runtime >"$log" 2>&1; then
    echo 'A failing migration stage unexpectedly succeeded.' >&2
    exit 1
  fi
  if [[ "$injection" == migration ]]; then
    grep -Fq 'Set CMS_EXPECTED_DATABASE' "$log"
  elif [[ "$injection" == schema ]]; then
    grep -Fq 'Prisma migration failed' "$log"
  else
    grep -Fq 'Runtime privilege application failed' "$log"
  fi
  ! grep -Fq "$canary" "$log" || exit 1
  [[ $(tail -1 "$work/runtime-states") == migration_failed ]]
  [[ -z $("$fixture_compose" ps --status running -q api worker) ]]
  [[ $(state) == "$initial_state" ]]
done
operation=rollback
injection=smoke
: >"$work/runtime-states"
: >"$work/runtime-steps"
if cms_apply_release_runtime >"$log" 2>&1; then
  echo 'A failing smoke probe unexpectedly advanced release state.' >&2
  exit 1
fi
[[ $(tail -1 "$work/runtime-states") == smoke_failed ]]
injection=none
: >"$work/runtime-states"
cms_apply_release_runtime
[[ $(tail -1 "$work/runtime-states") == active && ! -s "$work/runtime-steps" ]]
[[ $(state) == "$initial_state" ]]
echo 'PASS deployment runtime left old writers stopped after migration and grant failures'
echo 'PASS runtime rollback skipped migration, preserved database counts and detected failed smoke'
expect_failure 'CMS API could not start.' "$fixture_compose" run --pull never --rm --no-deps \
  -e "CMS_API_PORT=$canary" api
expect_failure 'Background worker could not start.' "$fixture_compose" run --pull never --rm --no-deps \
  -e "CMS_WORKER_CONCURRENCY=$canary" worker
echo 'PASS migration target, Prisma schema, PostgreSQL grant, API and worker startup failures'

# A duplicate-key DETAIL contains the data value when PostgreSQL emits verbose
# logging. This transaction only touches a connection-local temporary table.
if "$fixture_compose" exec -T db sh -ec '
  export PGUSER=$POSTGRES_USER PGPASSWORD=$(cat /run/secrets/postgres_password)
  psql -Xq -v ON_ERROR_STOP=1 -d "$POSTGRES_DB"
' >"$log" 2>&1 <<SQL
CREATE TEMP TABLE synthetic_log_canary (value text UNIQUE);
INSERT INTO synthetic_log_canary VALUES ('$canary'), ('$canary');
SQL
then
  echo 'The synthetic SQL error unexpectedly succeeded.' >&2
  exit 1
fi
# Reject an unknown callback token without logging its path or request body.
callback_token=$(openssl rand -hex 32)
status=$(curl --silent --show-error --max-time 5 --cacert "$CMS_VERIFY_CA_FILE" \
  -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
  --data "{\"Body\":{\"stkCallback\":{\"CheckoutRequestID\":\"$canary\"}}}" \
  "$CMS_PROD_ORIGIN/api/v1/mpesa/callback/$callback_token")
[[ "$status" == 201 || "$status" == 200 ]]
"$fixture_compose" exec -T -e "REDISCLI_AUTH=$canary" redis redis-cli PING >"$log" 2>&1 || true
grep -Eq 'WRONGPASS|NOAUTH' "$log"
# Inspect service logs, since client-side diagnostics are a separate boundary.
"$fixture_compose" logs --no-color db api worker redis nginx >"$log" 2>&1
if grep -Fq -e "$canary" -e "$callback_token" "$log"; then
  echo 'Synthetic confidential canary appeared in a service log.' >&2
  exit 1
fi
echo 'PASS SQL constraint, grants, Redis authentication and unrecognized callback canaries absent from service logs'

docker pause "$db" >/dev/null
status=$(curl --silent --show-error --max-time 8 --cacert "$CMS_VERIFY_CA_FILE" \
  -o /dev/null -w '%{http_code}' "$CMS_PROD_ORIGIN/api/v1/health/ready")
[[ "$status" == 503 ]]
curl --fail --silent --show-error --max-time 5 --cacert "$CMS_VERIFY_CA_FILE" \
  "$CMS_PROD_ORIGIN/api/v1/health/live" >/dev/null
docker unpause "$db" >/dev/null
for attempt in {1..20}; do
  if curl --fail --silent --max-time 5 --cacert "$CMS_VERIFY_CA_FILE" \
    "$CMS_PROD_ORIGIN/api/v1/health/ready" >/dev/null; then
    echo 'PASS HTTPS readiness failed closed during PostgreSQL stall and recovered after resume'
    exit 0
  fi
  sleep 1
done
echo 'HTTPS readiness did not recover.' >&2
exit 1
