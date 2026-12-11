#!/usr/bin/env bash
set -euo pipefail
umask 077

kind=${1:?Usage: upload-backup.sh artifact|manifest <file>}
file=${2:?Usage: upload-backup.sh artifact|manifest <file>}
remote=${CMS_BACKUP_REMOTE:?Set CMS_BACKUP_REMOTE to an approved offsite namespace}
config=${RCLONE_CONFIG:?Set RCLONE_CONFIG to a protected S3 remote configuration file}
name=${file##*/}
timeout_seconds=${CMS_BACKUP_TRANSFER_TIMEOUT_SECONDS:-900}
fail() { echo "$1" >&2; exit 1; }

[[ -f "$config" && ! -L "$config" && $(stat -c '%a' -- "$config") == 600 ]] ||
  fail 'Offsite transfer requires a mode-0600 configuration file.'
[[ -f "$file" && ! -L "$file" && -s "$file" ]] || fail 'Offsite input is missing or empty.'
case "$kind" in
  artifact) extension='dump\.gpg' ;;
  manifest) extension='manifest\.json' ;;
  *) fail 'Invalid offsite object type.' ;;
esac
[[ "$name" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}\.${extension}$ ]] ||
  fail 'Offsite object name is invalid.'
[[ "$remote" =~ ^[a-zA-Z0-9_-]+:[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$ && "$remote" != *..* && "$remote" != */ ]] ||
  fail 'Offsite remote must identify an explicit named namespace.'
[[ "$timeout_seconds" =~ ^[1-9][0-9]{1,3}$ && "$timeout_seconds" -ge 10 && "$timeout_seconds" -le 3600 ]] ||
  fail 'Offsite transfer timeout is invalid.'

remote_name=${remote%%:*}
transport_options=()
rclone_safe() {
  # Endpoint overrides may be applied to transfers without appearing in config redacted.
  timeout --kill-after=15s "$timeout_seconds" env -u RCLONE_S3_ENDPOINT \
    -u "RCLONE_CONFIG_${remote_name^^}_ENDPOINT" rclone --config "$config" --no-check-certificate=false \
    --contimeout 10s --timeout 30s --retries 3 "${transport_options[@]}" "$@" 2>/dev/null
}
redacted=$(rclone_safe config redacted "$remote_name") ||
  fail 'Offsite remote configuration could not be read.'
[[ $(awk -F ' = ' '$1=="type" {print $2}' <<< "$redacted") == s3 ]] ||
  fail 'Offsite transfer requires an S3-compatible remote.'
endpoint=$(awk -F ' = ' '$1=="endpoint" {print $2}' <<< "$redacted")
if [[ -n "$endpoint" && "$endpoint" != https://* ]]; then
  [[ ${CMS_TEST_DATABASE:-false} == true && ${CMS_BACKUP_ENVIRONMENT:-} == synthetic-test &&
    "$endpoint" =~ ^http://127\.0\.0\.1:[0-9]{1,5}$ ]] ||
    fail 'Offsite transfer requires an HTTPS endpoint.'
else
  version=$(rclone_safe version) || fail 'Offsite rclone version could not be verified.'
  version=${version%%$'\n'*}
  [[ "$version" =~ ^rclone\ v([0-9]{1,4})\.([0-9]{1,4})\.[0-9]{1,4}(\+[a-zA-Z0-9.-]+)?$ ]] &&
    (( 10#${BASH_REMATCH[1]} > 1 || (10#${BASH_REMATCH[1]} == 1 && 10#${BASH_REMATCH[2]} >= 76) )) ||
    fail 'Offsite HTTPS transfer requires stable rclone 1.76.0 or newer to reject HTTPS downgrades.'
  transport_options=(--allow-https-downgrade=false)
fi

destination="$remote/$name"
rclone_safe copyto --immutable "$file" "$destination" ||
  fail 'Offsite upload failed.'
local_digest=$(sha256sum < "$file")
remote_digest=$(rclone_safe cat "$destination" | sha256sum) ||
  fail 'Offsite verification download failed.'
[[ "$local_digest" == "$remote_digest" ]] ||
  fail 'Offsite verification checksum differs from the local artifact.'
echo "Offsite $kind verified."
