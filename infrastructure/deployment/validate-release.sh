#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
manifest=${1:?Usage: validate-release.sh <manifest.json>}
node "$root/scripts/validate-release-manifest.cjs" "$manifest"
"$root/infrastructure/deployment/verify-release-attestations.sh" "$manifest"
