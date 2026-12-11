#!/usr/bin/env bash

cms_publish_backup_metrics() (
  set -euo pipefail
  umask 022
  local directory=${CMS_BACKUP_METRICS_DIR:-}
  [[ -n "$directory" ]] || return 0
  [[ "$directory" == /* && "$directory" != / && -d "$directory" && ! -L "$directory" ]] || return 1
  local buffer
  buffer=$(mktemp "$directory/.cms-backup.XXXXXX") || return 1
  trap 'rm -f -- "$buffer"' EXIT
  printf '%s\n' \
    "cms_backup_last_verified_timestamp_seconds $1" \
    "cms_backup_last_duration_seconds $2" \
    "cms_backup_last_artifact_bytes $3" > "$buffer" || return 1
  chmod 644 "$buffer" || return 1
  mv -f -- "$buffer" "$directory/cms-backup.prom"
)
