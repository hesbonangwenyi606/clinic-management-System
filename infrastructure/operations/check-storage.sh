#!/usr/bin/env bash
set -euo pipefail

# Pass the actual Docker, backup and monitoring filesystem directories.
(( $# )) || { echo 'Usage: check-storage.sh <absolute-directory> [...]' >&2; exit 2; }
min_kb=${CMS_OPS_MIN_FREE_KB:-2097152}
min_inodes=${CMS_OPS_MIN_FREE_INODES:-10000}
[[ "$min_kb" =~ ^[1-9][0-9]{0,11}$ && "$min_inodes" =~ ^[1-9][0-9]{0,11}$ ]] || {
  echo 'Storage thresholds must be positive integers.' >&2
  exit 2
}
for directory in "$@"; do
  [[ "$directory" == /* && -d "$directory" && -x "$directory" ]] || {
    echo 'A configured storage directory is missing or inaccessible.' >&2
    exit 1
  }
  free_kb=$(df -Pk -- "$directory" | awk 'END {print $4}')
  read -r total_inodes free_inodes < <(df -Pi -- "$directory" | awk 'END {print $2, $4}')
  if [[ ! "$free_kb" =~ ^[0-9]+$ ]] || (( free_kb < min_kb )); then
    echo 'A configured filesystem has insufficient free space.' >&2
    exit 1
  fi
  if [[ "$total_inodes" == 0 && "$(stat -f -c '%T' -- "$directory")" == btrfs ]]; then
    echo 'Btrfs allocates inodes dynamically. Review metadata allocation alongside free space.'
  elif [[ ! "$free_inodes" =~ ^[0-9]+$ ]] || (( free_inodes < min_inodes )); then
    echo 'A configured filesystem has insufficient free inodes or unavailable inode counts.' >&2
    exit 1
  fi
done
echo 'Storage preflight passed.'
