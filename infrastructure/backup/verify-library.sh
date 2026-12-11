#!/usr/bin/env bash

cms_verify_archive() {
  local artifact=$1 manifest=$2 trusted_digest=$3 work=$4
  local actual available_kb size minimum_kb
  [[ "$trusted_digest" =~ ^[a-f0-9]{64}$ && -f "$manifest" && ! -L "$manifest" ]] ||
    { echo 'A trusted manifest and SHA-256 are required.' >&2; return 1; }
  cp -- "$manifest" "$work/manifest.json"
  actual=$(sha256sum < "$work/manifest.json")
  [[ "${actual%% *}" == "$trusted_digest" ]] ||
    { echo 'Backup manifest does not match the custodian-approved digest.' >&2; return 1; }
  [[ -f "$artifact" && ! -L "$artifact" && -s "$artifact" ]] ||
    { echo 'Encrypted archive is missing or invalid.' >&2; return 1; }
  size=$(stat -c '%s' -- "$artifact")
  minimum_kb=${CMS_RESTORE_MIN_FREE_KB:-1048576}
  [[ "$minimum_kb" =~ ^[1-9][0-9]{0,10}$ ]] ||
    { echo 'Restore scratch size setting is invalid.' >&2; return 1; }
  available_kb=$(df -Pk -- "$work" | awk 'NR==2 {print $4}')
  (( available_kb >= minimum_kb && available_kb >= 2 * (size / 1024 + 1) )) ||
    { echo 'Insufficient private temporary storage for restore verification.' >&2; return 1; }
  mkdir -- "$work/input"
  local staged_artifact="$work/input/${artifact##*/}"
  cp -- "$artifact" "$staged_artifact"
  node "$script_dir/backup-metadata.cjs" manifest "$staged_artifact" "$work/manifest.json" > "$work/validated.json"
  timeout --kill-after=15s 30m gpg --batch --quiet --output "$work/restore.dump" --decrypt "$staged_artifact" \
    2>"$work/verify-error" ||
    { echo 'Backup decryption or OpenPGP integrity verification failed.' >&2; return 1; }
  timeout 30s pg_restore --list "$work/restore.dump" > "$work/archive.index" 2>"$work/verify-error" ||
    { echo 'PostgreSQL archive index could not be read.' >&2; return 1; }
}
