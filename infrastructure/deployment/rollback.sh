#!/usr/bin/env bash
set -euo pipefail
manifest=${1:?Usage: rollback.sh <previous-verified-release-manifest.json>}
state_file=${CMS_DEPLOY_STATE_FILE:-/var/lib/clinic-cms/release.json}
root=$(cd "$(dirname "$0")/../.." && pwd)
[[ -f "$state_file" ]] || { echo 'No current release state is recorded.' >&2; exit 1; }
lock_file=${CMS_DEPLOY_LOCK_FILE:-/var/lock/clinic-cms-deploy.lock}
source "$root/infrastructure/deployment/lock.sh"
cms_acquire_deployment_lock "$lock_file"
export CMS_DEPLOY_LOCK_HELD=true
"$root/infrastructure/deployment/validate-release.sh" "$manifest"
current_revision=$(node -e 'const fs=require("node:fs");const path=require("node:path");process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).gitRevision)' "$state_file")
[[ "$(node -e 'const fs=require("node:fs");process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).status||"active")' "$state_file")" == active ]] || { echo 'Current release state is incomplete; resolve the prior deployment before rollback.' >&2; exit 1; }
target_revision=$(node -e 'const fs=require("node:fs");const path=require("node:path");process.stdout.write(JSON.parse(fs.readFileSync(path.resolve(process.argv[1]),"utf8")).gitRevision)' "$manifest")
[[ "$current_revision" != "$target_revision" ]] || { echo 'Selected rollback is already active.' >&2; exit 1; }
node "$root/scripts/check-rollback-compatibility.cjs" "$manifest" "$state_file"
export CMS_BACKUP_PREREQUISITE_CHECK=${CMS_BACKUP_PREREQUISITE_CHECK:?Set CMS_BACKUP_PREREQUISITE_CHECK}
"$root/infrastructure/deployment/deploy.sh" "$manifest"
