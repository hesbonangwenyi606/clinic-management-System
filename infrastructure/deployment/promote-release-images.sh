#!/usr/bin/env bash
set -euo pipefail
: "${GHCR_OWNER:?}" "${GHCR_REPOSITORY:?}" "${RELEASE_TAG:?}" "${VCS_REF:?}"
[[ "$GHCR_OWNER" =~ ^[a-z0-9-]+$ && "$GHCR_REPOSITORY" =~ ^[a-z0-9._-]+$ ]]
[[ "$RELEASE_TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$ ]]
[[ "$VCS_REF" =~ ^[a-f0-9]{40}$ ]]
repository="ghcr.io/${GHCR_OWNER,,}/${GHCR_REPOSITORY,,}"
workflow="${GITHUB_REPOSITORY:?}/${GITHUB_WORKFLOW_FILE:-.github/workflows/release.yml}"

# Verify every image before adding a release alias to any of them.
while read -r component reference; do
  [[ "$reference" == "$repository-$component@sha256:"* ]]
  gh attestation verify "oci://$reference" \
    --repo "$GITHUB_REPOSITORY" \
    --signer-workflow "$workflow" \
    --source-ref "refs/tags/$RELEASE_TAG" \
    --source-digest "$VCS_REF" \
    --deny-self-hosted-runners >/dev/null
done < release-output/image-digests.txt

while read -r component reference; do
  image=${reference%@*}
  docker buildx imagetools create --tag "$image:$RELEASE_TAG" "$reference"
done < release-output/image-digests.txt
echo "All verified image digests received the $RELEASE_TAG aliases without rebuilding."
