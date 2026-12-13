#!/usr/bin/env bash
set -euo pipefail

: "${CMS_TEST_DATABASE:?Set CMS_TEST_DATABASE=true}"
: "${CMS_VERIFY_CA_FILE:?Set the isolated certificate authority path}"
: "${CMS_VERIFY_COMPOSE:?Set a disposable-project Compose wrapper path}"
: "${CMS_PROD_DATABASE:?Set the disposable database name}"
[[ "$CMS_TEST_DATABASE" == true && "$CMS_PROD_DATABASE" =~ ^[a-z0-9_]+_test$ ]]
[[ -x "$CMS_VERIFY_COMPOSE" && -f "$CMS_VERIFY_CA_FILE" ]]
http="http://localhost:${CMS_VERIFY_HTTP_PORT:-4880}"
https="https://localhost:${CMS_VERIFY_HTTPS_PORT:-4443}"
[[ "${CMS_PROD_ORIGIN:-}" == "$https" ]]
compose="$CMS_VERIFY_COMPOSE"
tls=(--silent --show-error --max-time 5 --noproxy '*' --cacert "$CMS_VERIFY_CA_FILE")

"$compose" exec -T api sh -ec 'test "$CMS_TEST_DATABASE" = true && test "$CMS_EXPECTED_DATABASE" = "$1"' sh "$CMS_PROD_DATABASE"
"$compose" exec -T nginx nginx -t -c /tmp/cms-nginx.conf
curl "${tls[@]}" --fail "$https/" >/dev/null
curl "${tls[@]}" --fail "$https/api/v1/health/ready" >/dev/null
[[ $(curl "${tls[@]}" -o /dev/null -w '%{http_code}' "$https/api/v1/health/metrics") == 404 ]]
[[ $(curl "${tls[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' "$http/login?probe=1") == "308 $https/login?probe=1" ]]
[[ $(curl "${tls[@]}" -o /dev/null -w '%{http_code}' -H 'Host: wrong.invalid' "$http/") == 421 ]]
if curl "${tls[@]}" --resolve "wrong.invalid:${CMS_VERIFY_HTTPS_PORT:-4443}:127.0.0.1" \
    "https://wrong.invalid:${CMS_VERIFY_HTTPS_PORT:-4443}/" >/dev/null 2>&1; then
  echo 'Unexpected TLS acceptance for an unrecognized hostname.' >&2
  exit 1
fi
if curl --silent --max-time 5 --noproxy '*' "$https/" >/dev/null; then
  echo 'Unexpected TLS acceptance without the isolated certificate authority.' >&2
  exit 1
fi
echo 'PASS trusted TLS and same-origin routing, redirect, unknown host and untrusted certificate checks'

headers=$(curl "${tls[@]}" --dump-header - --output /dev/null "$https/api/v1/auth/me")
grep -Eqi '^cache-control: no-store[[:space:]]*$' <<< "$headers"
[[ $(grep -Eic '^strict-transport-security:' <<< "$headers") == 1 ]]
[[ $(grep -Eic '^x-frame-options:' <<< "$headers") == 1 ]]
[[ $(grep -Eic '^x-content-type-options:' <<< "$headers") == 1 ]]
[[ $(curl "${tls[@]}" -o /dev/null -w '%{http_code}' -H 'Origin: https://wrong.invalid' \
  -H 'Content-Type: application/json' --data '{"email":"negative-proxy@example.test"}' \
  "$https/api/v1/auth/password-recovery") == 403 ]]
echo 'PASS no-store, single security headers, cross-origin rejection'

# Use a separate route from password recovery and run after the browser suite.
# The twenty-per-minute route must enforce one network identity despite new accounts
# and addresses in the untrusted caller headers.
limited=0
accepted=0
run_id="$(openssl rand -hex 8)"
for i in $(seq 1 24); do
  status=$(curl "${tls[@]}" -o /dev/null -w '%{http_code}' -H "Origin: $https" \
    -H "X-Forwarded-For: 203.0.113.$i" -H "X-Real-IP: 198.51.100.$i" \
    -H "Forwarded: for=192.0.2.$i;proto=http" -H 'X-Forwarded-Proto: http' \
    -H 'Content-Type: application/json' --data "{\"email\":\"edge-$run_id-$i@example.test\"}" \
    "$https/api/v1/auth/invitation/resend")
  case "$status" in
    201) accepted=$((accepted + 1)) ;;
    429) limited=$((limited + 1)) ;;
    *) echo "Unexpected synthetic throttle status $status." >&2; exit 1 ;;
  esac
done
(( accepted > 0 && accepted <= 20 && limited >= 4 ))
printf 'PASS forged forwarding headers shared one network limit (%s accepted, %s throttled)\n' "$accepted" "$limited"

api="$("$compose" ps -q api)"
project=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$api")
[[ "$project" == cms*-test* || "$project" == cms11-edge-local ]]
for service in api web worker db redis; do
  container=$("$compose" ps -q "$service")
  [[ -n "$container" ]]
  [[ $(docker inspect -f '{{len .HostConfig.PortBindings}}' "$container") == 0 ]]
done

for service in db redis; do
  container=$("$compose" ps -q "$service")
  ip=$(docker inspect -f "{{(index .NetworkSettings.Networks \"${project}_data\").IPAddress}}" "$container")
  [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
  port=5432
  [[ "$service" == db ]] || port=6379
  if "$compose" exec -T nginx nc -w 2 "$ip" "$port" </dev/null; then
    echo "Nginx unexpectedly reached $service." >&2
    exit 1
  fi
  "$compose" exec -T web node -e '
    const sock = require("node:net").connect(+process.argv[2], process.argv[1]);
    sock.setTimeout(1500);
    sock.once("connect", () => process.exit(1));
    sock.once("error", () => process.exit(0));
    sock.once("timeout", () => process.exit(0));
  ' "$ip" "$port"
done
echo 'PASS no private service publications; web and Nginx denied direct PostgreSQL and Redis connections'
