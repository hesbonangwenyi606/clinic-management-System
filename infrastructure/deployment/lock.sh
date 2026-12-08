#!/usr/bin/env bash
cms_acquire_deployment_lock() {
  local lock_file=${1:?lock path required}
  mkdir -p "$(dirname "$lock_file")"
  exec {CMS_DEPLOY_LOCK_FD}>"$lock_file"
  flock -n "$CMS_DEPLOY_LOCK_FD" || { echo 'Another deployment or rollback holds the deployment lock.' >&2; return 1; }
}
