#!/usr/bin/env bash
# Internal helper for verify-https-release.sh. Requires its isolated fixture.
set -euo pipefail
[[ ${CMS_TEST_DATABASE:-} == true && ${CMS_PROD_DATABASE:-} =~ ^cms13https_[a-f0-9]{12}_test$ ]]
stamp=${CMS_PROD_DATABASE#cms13https_}
[[ ${CMS_VERIFY_PROJECT:-} == "cms13-test-${stamp%_test}" ]]
[[ -x ${CMS_VERIFY_COMPOSE:?} && -d ${CMS_VERIFY_WORK:?} ]]
real_docker=$(command -v docker)
export CMS_TEST_REAL_DOCKER="$real_docker" CMS_TEST_DOCKER_PATH="$PATH"
export CMS_DEPLOY_PROJECT="$CMS_VERIFY_PROJECT"
export CMS_DEPLOY_ENV_FILE="$CMS_VERIFY_WORK/boot-fixture.env"
for variable in CMS_PROD_DATABASE CMS_SECRET_DIR CMS_PROD_DOMAIN CMS_PROD_ORIGIN; do
  printf '%s=%s\n' "$variable" "${!variable}"
done >"$CMS_DEPLOY_ENV_FILE"
export CMS_VERIFY_ENV_FILE="$CMS_DEPLOY_ENV_FILE"
export CMS_DEPLOY_STATE_FILE="$CMS_VERIFY_WORK/recorded-release.json"
export CMS_DEPLOY_LOCK_FILE="$CMS_VERIFY_WORK/release.lock"
adapter="$CMS_VERIFY_WORK/boot-adapter"
mkdir -m 700 "$adapter"
cat >"$adapter/docker" <<'ADAPTER'
#!/usr/bin/env bash
set -euo pipefail
if [[ $# == 1 && "$1" == info ]]; then
  exec "$CMS_TEST_REAL_DOCKER" info
fi
[[ $# -ge 10 && "$1" == compose && "$2" == --project-name && "$3" == "$CMS_VERIFY_PROJECT" ]]
[[ "$4" == --env-file && "$5" == "$CMS_DEPLOY_ENV_FILE" && "$6" == --env-file && "$8" == -f && "$9" == compose.prod.yaml ]]
# The production helper has already checked the official repositories. Only map
# the repository names for the disposable project, and preserve every digest.
for entry in "CMS_API_IMAGE|api|$CMS_TEST_API_IMAGE" "CMS_WEB_IMAGE|web|$CMS_TEST_WEB_IMAGE" "CMS_MIGRATE_IMAGE|migration|$CMS_TEST_MIGRATE_IMAGE"; do
  IFS='|' read -r variable component selected <<< "$entry"
  expected="$variable=ghcr.io/hesbonangwenyi606/clinic-management-system-$component@${selected##*@}"
  grep -Fqx "$expected" "$7"
done
grep -Fqx "CMS_RELEASE_REVISION=${CMS_TEST_RELEASE_REVISION:?}" "$7"
[[ $(awk 'END {print NR}' "$7") == 4 ]]
shift 9
case "$*" in
  'config --quiet' | 'up -d --no-build --pull never --wait --wait-timeout 75 db redis' | 'up -d --no-build --pull never --no-deps --wait --wait-timeout 75 api worker web nginx') ;;
  *) echo 'Unexpected recorded-release Compose operation.' >&2; exit 2 ;;
esac
printf '%s\n' "$*" >>"$CMS_VERIFY_WORK/boot-commands"
export CMS_API_IMAGE="$CMS_TEST_API_IMAGE" CMS_WEB_IMAGE="$CMS_TEST_WEB_IMAGE" CMS_MIGRATE_IMAGE="$CMS_TEST_MIGRATE_IMAGE"
PATH="$CMS_TEST_DOCKER_PATH" exec "$CMS_VERIFY_COMPOSE" "$@"
ADAPTER
# The boot entry point unsets Compose selectors before handing off to Docker.
chmod 700 "$adapter/docker"
export CMS_TEST_API_IMAGE="$CMS_API_IMAGE" CMS_TEST_WEB_IMAGE="$CMS_WEB_IMAGE" CMS_TEST_MIGRATE_IMAGE="$CMS_MIGRATE_IMAGE"
node - "$CMS_DEPLOY_STATE_FILE" <<'NODE'
const fs = require('node:fs');
const env = process.env;
const image = (component, reference) => 'ghcr.io/hesbonangwenyi606/clinic-management-system-' +
  component + '@' + reference.split('@')[1];
const api = image('api', env.CMS_TEST_API_IMAGE);
const state = {
  status: 'migration_failed',
  gitRevision: env.CMS_TEST_RELEASE_REVISION,
  images: { api, worker: api, web: image('web', env.CMS_TEST_WEB_IMAGE),
    migration: image('migration', env.CMS_TEST_MIGRATE_IMAGE) },
};
fs.writeFileSync(process.argv[2], JSON.stringify(state));
NODE
boot="$CMS_VERIFY_ROOT/infrastructure/operations/start-deployed-stack.sh"
if PATH="$adapter:$PATH" bash "$boot" >"$CMS_VERIFY_WORK/boot-refusal.log" 2>&1; then
  echo 'Interrupted release was unexpectedly started.' >&2
  exit 1
fi
grep -Fq 'Recorded deployment is incomplete' "$CMS_VERIFY_WORK/boot-refusal.log" || {
  echo 'The interrupted-state check failed before it reached the recorded-state guard.' >&2
  exit 1
}
[[ ! -e "$CMS_VERIFY_WORK/boot-commands" ]]
node - "$CMS_DEPLOY_STATE_FILE" <<'NODE'
const fs = require('node:fs');
const file = process.argv[2];
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
state.status = 'active';
fs.writeFileSync(file, JSON.stringify(state));
NODE
PATH="$adapter:$PATH" bash "$boot"
diff -u "$CMS_VERIFY_WORK/boot-commands" - <<'COMMANDS'
config --quiet
up -d --no-build --pull never --wait --wait-timeout 75 db redis
up -d --no-build --pull never --no-deps --wait --wait-timeout 75 api worker web nginx
COMMANDS
