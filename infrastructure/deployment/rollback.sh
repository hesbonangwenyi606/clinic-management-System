#!/usr/bin/env bash
set -euo pipefail
manifest=${1:?Usage: rollback.sh <previous-verified-release-manifest.json>}
root=$(cd "$(dirname "$0")/../.." && pwd)
exec "$root/infrastructure/deployment/deploy.sh" --rollback "$manifest"
