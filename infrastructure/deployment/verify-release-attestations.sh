#!/usr/bin/env bash
set -euo pipefail
manifest=${1:?Usage: verify-release-attestations.sh <release-manifest.json>}
repository=${CMS_GITHUB_REPOSITORY:-hesbonangwenyi606/clinic-management-System}
workflow="${repository}/.github/workflows/release.yml"
root=$(cd "$(dirname "$0")/../.." && pwd)
manifest=$(realpath -- "$manifest")
command -v gh >/dev/null || { echo 'GitHub CLI is required to verify release attestations.' >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo 'Authenticate GitHub CLI with read access to release attestations.' >&2; exit 1; }

node - "$manifest" <<'NODE' | while IFS= read -r reference; do
const fs = require('node:fs');
const manifest = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
console.log(manifest.images.web);
console.log(manifest.images.api);
console.log(manifest.images.migration);
NODE
  gh attestation verify "oci://$reference" \
    --repo "$repository" \
    --signer-workflow "$workflow" \
    --source-ref "refs/tags/$(node -e 'const fs=require("node:fs");process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).releaseVersion)' "$manifest")" \
    --source-digest "$(node -e 'const fs=require("node:fs");process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).gitRevision)' "$manifest")" \
    --deny-self-hosted-runners >/dev/null
done

gh attestation verify "$manifest" \
  --repo "$repository" \
  --signer-workflow "$workflow" \
  --source-ref "refs/tags/$(node -e 'const fs=require("node:fs");process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).releaseVersion)' "$manifest")" \
  --source-digest "$(node -e 'const fs=require("node:fs");process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).gitRevision)' "$manifest")" \
  --deny-self-hosted-runners >/dev/null
echo 'Release manifest and all image attestations verified.'
