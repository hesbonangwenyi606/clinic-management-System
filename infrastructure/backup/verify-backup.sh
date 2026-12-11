#!/usr/bin/env bash
set -euo pipefail
umask 077

artifact=${1:?Usage: verify-backup.sh <encrypted.dump.gpg> <trusted-manifest-sha256>}
trusted_digest=${2:?Provide the manifest SHA-256 from trusted storage or the recovery custodian}
manifest=${artifact%.dump.gpg}.manifest.json
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
scratch=${CMS_BACKUP_SCRATCH_DIR:-/dev/shm}
[[ "$scratch" == /* && $(stat -f -c '%T' -- "$scratch") == tmpfs ]] ||
  { echo 'A protected tmpfs is required for decrypted backup data.' >&2; exit 1; }
work=$(mktemp -d "$scratch/cms-verify.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
source "$script_dir/verify-library.sh"
cms_verify_archive "$artifact" "$manifest" "$trusted_digest" "$work"
echo 'Trusted manifest, ciphertext, decryption and PostgreSQL archive index checks passed.'
