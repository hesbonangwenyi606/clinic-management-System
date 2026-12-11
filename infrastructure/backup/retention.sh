#!/usr/bin/env bash
set -euo pipefail
umask 077
directory=${CMS_BACKUP_DIRECTORY:?Set CMS_BACKUP_DIRECTORY to the explicit backup namespace}
[[ "$directory" == /* && "$directory" != / && -d "$directory" && ! -L "$directory" &&
  $(stat -c '%a' -- "$directory") == 700 ]] ||
  { echo 'Retention requires an explicit private backup directory.' >&2; exit 1; }
exec 9>"$directory/.backup.lock"
flock -n 9 || { echo 'Backup or another retention operation is active.' >&2; exit 1; }
exec python3 "$(dirname "$0")/retention.py" "$directory" "$@"
