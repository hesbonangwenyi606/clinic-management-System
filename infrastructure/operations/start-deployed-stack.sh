#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
env_file=${CMS_DEPLOY_ENV_FILE:?Set the protected production environment file}
state_file=${CMS_DEPLOY_STATE_FILE:-/var/lib/clinic-cms/release.json}
lock_file=${CMS_DEPLOY_LOCK_FILE:-/var/lock/clinic-cms-deploy.lock}
project=${CMS_DEPLOY_PROJECT:-clinic-prod}
source "$root/infrastructure/deployment/lock.sh"
cms_acquire_deployment_lock "$lock_file"
[[ -r "$env_file" && -r "$state_file" ]] || { echo 'Production configuration or release state is missing.' >&2; exit 1; }

release_env=$(mktemp "${TMPDIR:-/tmp}/cms-boot-release.XXXXXX")
trap 'rm -f -- "$release_env"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
node - "$state_file" "$release_env" <<'NODE'
const fs = require('node:fs');
const state = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
if (state.status !== 'active') throw Error('Recorded deployment is incomplete; refusing automatic service startup.');
const values = {};
for (const [key, image, component] of [
  ['CMS_WEB_IMAGE', 'web', 'web'],
  ['CMS_API_IMAGE', 'api', 'api'],
  ['CMS_MIGRATE_IMAGE', 'migration', 'migration'],
]) {
  const prefix = `ghcr.io/hesbonangwenyi606/clinic-management-system-${component}@sha256:`;
  const value = state.images?.[image];
  if (typeof value !== 'string' || !value.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(value.slice(prefix.length))) {
    throw Error('Active release image identity is missing or invalid.');
  }
  values[key] = value;
}
if (state.images.worker !== values.CMS_API_IMAGE || !/^[a-f0-9]{40}$/.test(state.gitRevision ?? '')) {
  throw Error('Active release worker or revision identity is invalid.');
}
values.CMS_RELEASE_REVISION = state.gitRevision;
fs.writeFileSync(process.argv[3], Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(''));
NODE
cd "$root"
unset CMS_PROD_DATABASE CMS_SECRET_DIR CMS_PROD_DOMAIN CMS_PROD_ORIGIN
unset CMS_WEB_IMAGE CMS_API_IMAGE CMS_MIGRATE_IMAGE CMS_RELEASE_REVISION COMPOSE_PROFILES
compose=(docker compose --project-name "$project" --env-file "$env_file" --env-file "$release_env" -f compose.prod.yaml)
if [[ "${CMS_BACKUP_HOST_ACCESS:-false}" == true ]]; then
  compose+=(-f compose.backup.yaml)
fi
if [[ "${CMS_MONITORING_ENABLED:-false}" == true ]]; then
  compose+=(-f compose.monitoring.yaml)
fi
timeout 25s docker info >/dev/null
"${compose[@]}" config --quiet
"${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 75 db redis
"${compose[@]}" up -d --no-build --pull never --no-deps --wait --wait-timeout 75 api worker web nginx

if [[ "${CMS_MONITORING_ENABLED:-false}" == true ]]; then
  configured=$("${compose[@]}" config --services)
  monitoring=()
  while IFS= read -r service; do
    case "$service" in
      nginx|db|redis|web|api|worker|migrate|bootstrap|'') ;;
      *) monitoring+=("$service") ;;
    esac
  done <<< "$configured"
  if (( ${#monitoring[@]} )); then
    "${compose[@]}" up -d --no-build --pull never --no-deps "${monitoring[@]}"
  fi
fi
echo 'Current immutable release services started.'
