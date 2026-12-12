# Container security remediation

The release gate evaluates the exact published application artifact identities. Local scans support triage and candidate verification. A result on an earlier image remains historical evidence for that image.

## Method

Trivy 0.76.2 runs against one local Linux AMD64 Docker archive at a time, without a Docker socket mount or network access in the scanning container. Include OS packages, application packages and embedded binaries. Record the input reference, Docker content identity, scanner database timestamp, package inventory and JSON findings alongside each scan. Generate CycloneDX for application images from the same scan evidence with Trivy's offline converter.

```bash
docker save --platform linux/amd64 -o "$work/image.tar" "$image"
docker run --rm --pull never --network none --cpus 1 --memory 640m \
  --user "$(id -u):$(id -g)" \
  --mount "type=bind,source=$work,target=/work,readonly" \
  --mount "type=bind,source=$database,target=/cache/db,readonly" \
  --tmpfs "/cache:uid=$(id -u),gid=$(id -g),mode=0755,size=67108864" \
  aquasec/trivy:0.76.2 image --skip-db-update --skip-version-check \
  --offline-scan --cache-dir /cache --scanners vuln --input /work/image.tar \
  --list-all-pkgs --format json --no-progress --timeout 3m >"$report"
```

The first support scans used the completed database snapshot updated on 2026-12-10 at 13:11:34 UTC, before its stated next update on 2026-12-11 at 13:11:34 UTC. A refresh on the default mirror reached its two-minute timeout. A retry through GHCR exited 137 while writing the database to tmpfs. The incomplete refresh was discarded. A disk-backed retry completed at 12:39 UTC on December 11 and obtained the snapshot updated that day at 07:12:25 UTC. Results retain the snapshot timestamp in `database-metadata.json`.

## Support images

These are the December 11 rerun results against pinned image references with the refreshed database. Counts are scanner rows and may repeat across binaries or containers. The fix column counts high and critical rows where a scanner lists a candidate version. A listed version may require an image or embedded-binary update.

| Image               | High | Critical | Candidate fix | Main exposure reviewed                          |
| ------------------- | ---: | -------: | ------------: | ----------------------------------------------- |
| PostgreSQL 16.16    |  126 |        4 |            46 | Internal data and migration networks            |
| Redis 8.4.4         |   18 |        0 |            18 | Internal data network                           |
| Nginx 1.30.7        |   14 |        0 |            14 | Client-facing HTTPS and reverse proxy           |
| Prometheus 3.1.0    |  112 |        4 |           112 | Private administrative and scrape interfaces    |
| Grafana 12.4.17     |   10 |        0 |            10 | Private administrative and dashboard interfaces |
| Alertmanager 0.28.1 |   96 |        2 |            98 | Private UI and notification delivery            |
| Node Exporter 1.8.2 |   50 |        1 |            51 | Private scrape interface                        |
| Mailpit 1.34.1      |    7 |        0 |             7 | Synthetic SMTP fixture                          |

Per-target findings, installed versions, candidate fixes and image identities are under `/tmp/cms14-security/support-scan-refreshed/`. The first results remain under `support-scan/`. The consolidated high/critical index is `/tmp/cms14-security/high-critical-index.json`.

| Release boundary         | Required disposition                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application dependencies | The DeepmergeTS npm audit fix must appear in the verified API/worker and migration artifacts. See the [dependency assessment](03-dependency-security-remediation.md).                                                                                                                                                                         |
| Debian base              | Same-line lookup returned the existing Node 24.19.0 Bookworm slim manifest. PostgreSQL's current 16 Bookworm manifest also matched the production digest. Validate vendor-fixed package versions and features actually present before proposing a broader base change.                                                                        |
| Redis and Nginx          | The floating Redis 8.4 Alpine and Nginx 1.30 Alpine references resolved to different digests. Their patch versions, scan improvements and the Redis/HTTPS regressions require evidence before replacing a production pin.                                                                                                                     |
| Monitoring binaries      | Inspect statically embedded Go standard-library and module versions in Prometheus, Alertmanager, Node Exporter and PostgreSQL's packaged tools. Updating packages in the host or the container base cannot replace code compiled into these executables. Validate a supported image refresh and test the private endpoints and alert routing. |
| Exceptions               | Document vendor status, package use, reachability, mitigation and affected digest individually. Require the release and security owners to approve any exception under the existing policy.                                                                                                                                                   |

The historical register included critical findings in Node's bundled npm tar and in the migration image's cached pnpm cross-spawn. The application entry points invoke Node directly. The migration script runs Prisma via Node and sends grants through `psql`. Bootstrap runs via Node's `--import tsx`. The scoped Dockerfile change removes bundled npm from the three production targets and the pnpm/Corepack cache from the migration target. Build and development stages retain the pinned toolchain.

Debian records CVE-2023-45853 against the zlib source package and explains that its Bookworm package build omits the affected MiniZip contribution. This supports review of the individual zlib1g finding. It does not change scanner or release-gate behavior. Debian also provides `perl-base` source fixes at `5.36.0-7+deb12u4` for critical findings reported on the previous Node-based candidates. Determine installed versions from the final scan before adding any package upgrade. [Debian zlib status](https://security-tracker.debian.org/tracker/CVE-2023-45853), [Debian Perl status](https://security-tracker.debian.org/tracker/CVE-2026-13221)

The [Phase 13A advisory index](../phase-13-monitoring-backups-and-reliability/25-phase-14-security-remediation-register.md) preserves prior scan findings. Local candidate and support scans retain vulnerability IDs and vendor fix information in raw artifacts. The immutable release scan and attestation gates continue to apply.

## December 12 application image follow-up

With the audited lockfile and bundled npm removed, the first local AMD64 images reported 34 high and four critical rows for both API and web, and 90 high and one critical row for migration. The Debian package refresh applies available Bookworm updates during the image build. The release build refreshes the Dockerfile stages that fetch Debian packages, so a cached package layer cannot prevent that update. The pinned Node image remains the base. The refreshed API and web scans each dropped to eight high and one critical row, with no fixed Debian version listed for those findings. The critical row is the previously reviewed zlib scan finding. Security clearance for the resulting image set remains open. [Docker Buildx stage cache documentation](https://docs.docker.com/reference/cli/docker/buildx/build/#ignore-build-cache-for-specific-stages---no-cache-filter)
