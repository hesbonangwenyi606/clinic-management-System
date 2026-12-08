# SBOM and artifact provenance

Release Buildx commands request BuildKit SBOM and maximum provenance for each production image. The image references and build revision are set in OCI labels. The API SBOM also describes the worker runtime because worker reuses the API digest. The release workflow configures GitHub artifact attestations for image digests and the manifest, and invokes `gh attestation verify` against repository, tag, source revision, workflow and AMD64 platform before promoting aliases. This configuration did not execute locally; no signing or attestation success is claimed.

The local web target reached final export but failed because host disk was full; actual production images, SBOMs and provenance artifacts were not produced or verified. Hosted execution is required before deployment manifests can be accepted.
