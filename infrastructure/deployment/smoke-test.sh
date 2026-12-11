#!/usr/bin/env bash
set -euo pipefail
manifest=${1:?Usage: smoke-test.sh <manifest.json> <env-file> <compose-file> <project>}
env_file=${2:?}
compose_file=${3:?}
project=${4:?}
release_env=${5:?Usage: smoke-test.sh <manifest.json> <env-file> <compose-file> <project> <release-env-file>}
origin=$(grep '^CMS_PROD_ORIGIN=' "$env_file" | cut -d= -f2-)
[[ "$origin" == https://* ]] || { echo 'Production origin must use HTTPS.' >&2; exit 1; }
expected=$(node -e 'const fs=require("node:fs"); const path=require("node:path"); process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).gitRevision)' "$manifest")
unset CMS_PROD_DATABASE CMS_SECRET_DIR CMS_PROD_DOMAIN CMS_PROD_ORIGIN
unset CMS_WEB_IMAGE CMS_API_IMAGE CMS_MIGRATE_IMAGE CMS_RELEASE_REVISION COMPOSE_PROFILES
compose=(docker compose --project-name "$project" --env-file "$env_file" --env-file "$release_env" -f "$compose_file")
for service in nginx web api worker db redis; do
  status=$("${compose[@]}" ps --status running --services "$service")
  [[ "$status" == "$service" ]] || { echo "Service is not running: $service" >&2; exit 1; }
done
domain=$(grep '^CMS_PROD_DOMAIN=' "$env_file" | cut -d= -f2-)
redirect=$(curl --silent --show-error --max-time 10 --output /dev/null --write-out '%{http_code} %{redirect_url}' --head "http://$domain/")
[[ "$redirect" == 301\ https://* || "$redirect" == 308\ https://* ]] || { echo 'HTTP did not redirect to HTTPS.' >&2; exit 1; }
curl --fail --silent --show-error --max-time 10 "$origin/api/v1/health/ready" >/dev/null
headers=$(mktemp "${TMPDIR:-/tmp}/cms-smoke-headers.XXXXXX")
trap 'rm -f "$headers"' EXIT
curl --fail --silent --show-error --max-time 10 --dump-header "$headers" --output /dev/null "$origin/"
grep -Eiq '^strict-transport-security:' "$headers" || { echo 'HTTPS response is missing HSTS.' >&2; exit 1; }
grep -Eiq '^x-content-type-options:[[:space:]]*nosniff' "$headers" || { echo 'HTTPS response is missing nosniff protection.' >&2; exit 1; }
for service in web api; do
  container=$("${compose[@]}" ps -q "$service")
  actual=$(docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$container")
  [[ "$actual" == "$expected" ]] || { echo "Running $service image revision does not match release manifest." >&2; exit 1; }
done
worker=$("${compose[@]}" ps -q worker)
docker top "$worker" -eo args | grep -F 'dist/worker.js' >/dev/null || { echo 'Worker process is not running.' >&2; exit 1; }
