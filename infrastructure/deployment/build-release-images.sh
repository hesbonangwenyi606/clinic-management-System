#!/usr/bin/env bash
set -euo pipefail
: "${GHCR_OWNER:?}" "${GHCR_REPOSITORY:?}" "${RELEASE_TAG:?}" "${VCS_REF:?}"
[[ "$GHCR_OWNER" =~ ^[a-z0-9-]+$ && "$GHCR_REPOSITORY" =~ ^[a-z0-9._-]+$ ]]
[[ "$VCS_REF" =~ ^[a-f0-9]{40}$ ]]
repository="ghcr.io/${GHCR_OWNER,,}/${GHCR_REPOSITORY,,}"
mkdir -p release-output
for target in web api production-migrate; do
  case "$target" in
    production-migrate) component=migration ;;
    *) component=$target ;;
  esac
  image="$repository-$component"
  metadata="release-output/${component}-build.json"
  docker buildx build \
    --platform linux/amd64 \
    --target "$target" \
    --build-arg NEXT_PUBLIC_API_URL=/ \
    --build-arg VCS_REF="$VCS_REF" \
    --build-arg VERSION="$RELEASE_TAG" \
    --no-cache-filter node-runtime,production-migrate \
    --cache-from "type=gha,scope=cms-production-$target" \
    --cache-to "type=gha,scope=cms-production-$target,mode=max" \
    --label "org.opencontainers.image.created=${BUILD_DATE:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}" \
    --tag "$image:$VCS_REF" \
    --sbom=true \
    --provenance=mode=max \
    --metadata-file "$metadata" \
    --push .
  digest=$(node -p "require('./$metadata')['containerimage.digest']")
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] || { echo "Build did not return an immutable digest for $component" >&2; exit 1; }
  printf '%s %s@%s\n' "$component" "$image" "$digest" >> release-output/image-digests.txt
done
while read -r component reference; do
  docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v "$PWD/release-output:/out" aquasec/trivy:0.76.2 \
    image --scanners vuln,secret --no-progress --format json --output "/out/${component}-trivy-raw.json" "$reference"
  node - "$component" <<'NODE'
const fs = require('node:fs');
const component = process.argv[2];
const report = require(`./release-output/${component}-trivy-raw.json`);
const results = report.Results ?? [];
const vulns = results.flatMap((r) => r.Vulnerabilities ?? []);
const secrets = results.flatMap((r) => r.Secrets ?? []);
const high = vulns.filter((v) => ['HIGH', 'CRITICAL'].includes(v.Severity));
const counts = Object.fromEntries(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'].map((severity) => [severity, vulns.filter((v) => v.Severity === severity).length]));
const summary = {
  component,
  scanStatus: high.length || secrets.length ? 'failed' : 'passed',
  vulnerabilityCounts: counts,
  findings: vulns.map(({ VulnerabilityID, PkgName, InstalledVersion, FixedVersion, Severity }) => ({ id: VulnerabilityID, package: PkgName, installedVersion: InstalledVersion, fixedVersion: FixedVersion, severity: Severity })),
  secretFindingCount: secrets.length,
};
fs.writeFileSync(`release-output/${component}-scan-summary.json`, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`${component} image scan (sanitized): ${JSON.stringify({ ...summary, findings: summary.findings.length })}`);
if (high.length || secrets.length) process.exit(1);
NODE
done < release-output/image-digests.txt
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  while read -r component reference; do
    printf '%s=%s\n' "$component" "${reference##*@}" >> "$GITHUB_OUTPUT"
  done < release-output/image-digests.txt
fi
cat release-output/image-digests.txt
echo 'Scanned immutable image digests are ready for attestation and promotion.'
