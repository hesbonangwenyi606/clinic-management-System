#!/usr/bin/env bash
set -euo pipefail

manifest_arg=${1:?Usage: deploy.sh <validated-manifest.json>}
manifest=$(realpath -- "$manifest_arg")
env_file=$(realpath -- "${CMS_DEPLOY_ENV_FILE:?Set CMS_DEPLOY_ENV_FILE to protected production environment file}")
compose_arg=${CMS_DEPLOY_COMPOSE_FILE:-compose.prod.yaml}
project=${CMS_DEPLOY_PROJECT:-clinic-prod}
state_file=${CMS_DEPLOY_STATE_FILE:-/var/lib/clinic-cms/release.json}
lock_file=${CMS_DEPLOY_LOCK_FILE:-/var/lock/clinic-cms-deploy.lock}
root=$(cd "$(dirname "$0")/../.." && pwd)
[[ "$compose_arg" == /* ]] || compose_arg="$root/$compose_arg"
compose_file=$(realpath -m -- "$compose_arg")
[[ "$state_file" == /* ]] || state_file="$PWD/$state_file"
[[ "$lock_file" == /* ]] || lock_file="$PWD/$lock_file"
cd "$root"

[[ -f "$manifest" && -f "$env_file" && -f "$compose_file" ]] || { echo 'Required release or deployment configuration is missing.' >&2; exit 1; }
"$root/infrastructure/deployment/validate-release.sh" "$manifest"
mkdir -p "$(dirname "$state_file")" "$(dirname "$lock_file")"
source "$root/infrastructure/deployment/lock.sh"
if [[ "${CMS_DEPLOY_LOCK_HELD:-false}" != true ]]; then
  cms_acquire_deployment_lock "$lock_file"
fi
if [[ -f "$state_file" ]]; then
  recorded_status=$(node -e 'const fs=require("node:fs"); const value=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); process.stdout.write(value.status||"active")' "$state_file")
  [[ "$recorded_status" == active ]] || { echo 'A prior deployment is incomplete; resolve its recorded state before starting another release.' >&2; exit 1; }
fi

for key in CMS_SECRET_DIR CMS_TLS_DIR CMS_ACME_DIR CMS_PROD_DATABASE CMS_PROD_DOMAIN CMS_PROD_ORIGIN CMS_NGINX_EDGE_IP CMS_EDGE_SUBNET CMS_SMTP_HOST CMS_SMTP_FROM; do
  grep -Eq "^${key}=.+" "$env_file" || { echo "Missing required deployment setting: $key" >&2; exit 1; }
done
secret_dir=$(grep '^CMS_SECRET_DIR=' "$env_file" | cut -d= -f2-)
key_file="$secret_dir/cms_auth_email_outbox_key"
[[ -f "$key_file" && -s "$key_file" ]] || { echo 'Required outbox encryption key is missing.' >&2; exit 1; }
encryption_key_fingerprint=$(sha256sum "$key_file" | cut -d' ' -f1)
[[ "$encryption_key_fingerprint" =~ ^[a-f0-9]{64}$ ]] || { echo 'Outbox encryption key identity could not be verified.' >&2; exit 1; }
compatibility_check=${CMS_DEPLOY_COMPATIBILITY_CHECK:-$root/scripts/check-deploy-compatibility.cjs}
[[ -x "$compatibility_check" ]] || { echo 'Deployment compatibility checker is not executable.' >&2; exit 1; }
"$compatibility_check" "$manifest" "$state_file"
backup_check=${CMS_BACKUP_PREREQUISITE_CHECK:?Set CMS_BACKUP_PREREQUISITE_CHECK to the approved executable backup readiness check}
[[ -x "$backup_check" ]] || { echo 'Backup prerequisite check is not executable.' >&2; exit 1; }
"$backup_check"
available_kb=$(df -Pk "${CMS_DATA_MOUNT:-/var/lib/docker}" | awk 'NR==2 {print $4}')
minimum_kb=${CMS_DEPLOY_MIN_FREE_KB:-2097152}
[[ "$available_kb" =~ ^[0-9]+$ && "$available_kb" -ge "$minimum_kb" ]] || { echo 'Insufficient free disk space for deployment.' >&2; exit 1; }

release_env=$(mktemp "${TMPDIR:-/tmp}/cms-release-compose.XXXXXX")
cleanup() { rm -f "$release_env"; }
trap cleanup EXIT
node - "$manifest" "$release_env" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const m = JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), 'utf8'));
const images = { CMS_WEB_IMAGE: m.images.web, CMS_API_IMAGE: m.images.api, CMS_MIGRATE_IMAGE: m.images.migration };
fs.writeFileSync(process.argv[3], Object.entries(images).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { mode: 0o600 });
NODE
compose=(docker compose --project-name "$project" --env-file "$env_file" --env-file "$release_env" -f "$compose_file")
"${compose[@]}" config --quiet
"${compose[@]}" pull nginx web api worker db redis migrate
for component in web api migration; do
  case "$component" in
    web) image=$(node -e 'const fs=require("node:fs");const path=require("node:path");process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).images.web)' "$manifest") ;;
    api) image=$(node -e 'const fs=require("node:fs");const path=require("node:path");process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).images.api)' "$manifest") ;;
    migration) image=$(node -e 'const fs=require("node:fs");const path=require("node:path");process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).images.migration)' "$manifest") ;;
  esac
  actual=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$image")
  expected=$(node -e 'const fs=require("node:fs");const path=require("node:path");process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).gitRevision)' "$manifest")
  [[ "$actual" == "$expected" ]] || { echo "Pulled $component image revision does not match release manifest." >&2; exit 1; }
done
previous_state=$(mktemp "${TMPDIR:-/tmp}/cms-release-previous.XXXXXX")
if [[ -f "$state_file" ]]; then cp -- "$state_file" "$previous_state"; else printf '{}\n' > "$previous_state"; fi
write_state() {
  local status=$1 temporary
  temporary=$(mktemp "${state_file}.XXXXXX")
  node - "$manifest" "$state_file" "$temporary" "$status" "$previous_state" "$encryption_key_fingerprint" <<'NODE'
const fs=require('node:fs'); const path=require('node:path');
const manifest=JSON.parse(fs.readFileSync(path.resolve(process.argv[2]),'utf8'));
const stateFile=process.argv[3], temporary=process.argv[4], status=process.argv[5], previousFile=process.argv[6], keyFingerprint=process.argv[7];
const previous=JSON.parse(fs.readFileSync(previousFile,'utf8'));
const compatibility={...manifest.compatibility,encryptionKeyFingerprint:keyFingerprint};
const state={status,releaseVersion:manifest.releaseVersion,gitRevision:manifest.gitRevision,images:manifest.images,database:manifest.database,compatibility,updatedAt:new Date().toISOString(),previous};
fs.writeFileSync(temporary,JSON.stringify(state,null,2)+'\n',{mode:0o600}); fs.renameSync(temporary,stateFile);
NODE
}
cleanup_previous() { cleanup; rm -f "$previous_state"; }
trap cleanup_previous EXIT
write_state in_progress
# Quiesce any existing writers and queue consumers before applying migrations,
# even when this host has no recorded release state yet. Nginx/web/database
# stay available; migration failure deliberately leaves API/worker stopped.
"${compose[@]}" stop api worker
# Migrations use the dedicated migration identity. Application containers are
# not recreated unless the migration one-shot exits successfully.
if ! "${compose[@]}" --profile maintenance run --rm migrate; then
  write_state migration_failed
  echo 'Migration failed; application services were not switched. Deployment state requires operator review.' >&2
  exit 1
fi
"${compose[@]}" up -d --remove-orphans nginx db redis web api worker
if ! "$root/infrastructure/deployment/smoke-test.sh" "$manifest" "$env_file" "$compose_file" "$project" "$release_env"; then
  write_state smoke_failed
  echo 'Readiness or smoke verification failed; release state requires operator review before another deployment.' >&2
  exit 1
fi
write_state active
cleanup_previous
release_version=$(node -e 'const fs=require("node:fs"); const path=require("node:path"); process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).releaseVersion)' "$manifest")
echo "Deployment verified and recorded: $release_version"
