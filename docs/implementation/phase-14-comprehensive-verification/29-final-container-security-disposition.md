# Final container security disposition

**Security clearance withheld.** The release workflow rejects any high or critical row and any secret. No exclusion was applied. Only authorized owners may consider risk acceptance, and a written proposal alone does not satisfy the automated release gate.

## Artifact scope

This comparison covers the three requested application artifacts. API and worker share an image. [Support images](04-container-security-remediation.md) have separate historical results and require owner review and current scans before use. On 13 December 2026, Docker Hub resolved Node 24.19.0 Bookworm slim to the already pinned `sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df`. The local builds reused the upgraded Bookworm layer. Authorized release builds refresh package stages. A change of distribution or unsupported package removal needs its own compatibility trial.

The baseline is the retained `cms-phase14-patched` image set labelled `ab1d859e81b1160cd14df1cb29353b77d2e0a42a`. Its label differs from the Git starting commit. Counts were remeasured on the actual image identities. The [local builds](33-final-release-candidate-verification.md) identify the source delta and final digests. Trivy 0.76.2 used the same database updated 2026-12-13 07:11:10 UTC for both sets. Rows count package occurrences, without multiplying the shared API image by its process count.

| Target             | Baseline SHA-256                                                   | High before | Critical before | High after | Critical after |
| ------------------ | ------------------------------------------------------------------ | ----------: | --------------: | ---------: | -------------: |
| web                | `b4203fc28cabd472188a29badb983956006d3949277a7dbed4ebf37fdb35dcca` |           8 |               1 |          8 |              1 |
| api                | `d1b9966f7a7b2f6853a7571002467f1b0909c13c7c5c504228e82a2f18144101` |           8 |               1 |          8 |              1 |
| production-migrate | `b3c0a0783701b70f140812b49ef23a0e59840e1e30978d454313d180e593245a` |          68 |               1 |          8 |              1 |

## Proposed decisions

All entries below are Debian packages. The scanner listed **no Bookworm fixed version** for any row. No application package contributed a high or critical row. Each retained entry follows the pinned Node base into web, API/worker and one-shot migration. The controls below limit likely exposure but do not establish non-reachability. Keep each entry open for vendor updates, a compatible base refresh and rescanning. Require security-owner review against each candidate digest.

| ID             | Severity | Installed package and version                 | Exposure and proposed action                                                                                                                                                                                                                                                          |
| -------------- | -------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CVE-2023-45853 | Critical | zlib1g 1:1.2.13.dfsg-1+deb12u1                | Same ID on all three. [Debian's Bookworm note](https://security-tracker.debian.org/tracker/CVE-2023-45853) says this source build excludes contrib/minizip. No separate MiniZip package was observed. Submit for component applicability review. Retain the gate pending disposition. |
| CVE-2026-41992 | High     | gzip 1.12-1                                   | LZH decompression may expose data. Node entry points do not invoke the gzip utility on uploads. Retain required base tools and prohibit untrusted archive processing.                                                                                                                 |
| CVE-2026-54369 | High     | libacl1 2.3.1-3                               | Symlink traversal in ACL handling. Non-root processes have limited writable paths. Review writable mounts and privileged maintenance operations.                                                                                                                                      |
| CVE-2026-16742 | High     | libsystemd0 and libudev1 252.39-1~deb12u2     | Local privilege issue in systemd-homed. Node starts directly, and the homed executable was absent from PATH. Verify affected component applicability.                                                                                                                                 |
| CVE-2025-69720 | High     | libtinfo6, ncurses-base and ncurses-bin 6.4-4 | Terminal handling memory corruption. Services have no interactive terminal requirement. Keep administrative terminal inputs trusted and review downstream patches.                                                                                                                    |
| CVE-2026-9538  | High     | perl-base 5.36.0-7+deb12u4                    | Archive::Tar resource exhaustion. Application entry points do not process tar archives through Perl. Verify module presence and maintain limits.                                                                                                                                      |

The migration image previously added Debian `postgresql-client` to invoke psql after Prisma migrations. That introduced the following migration-only rows. The grant file now performs its dynamic column revocations inside PostgreSQL using a PL/pgSQL loop. Prisma 6.19.3 executes the whole transaction against the same verified target. Identity checks, revocations, explicit grants and historical migrations are preserved. The independent backup and restore tools still use PostgreSQL clients. Verify the removals again at publication.

| Removed IDs                                                                                                                                                                                                                                | Installed packages and dependency path                                                                                   | Risk and proposed decision                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CVE-2026-107364, CVE-2026-112315, CVE-2026-112316, CVE-2026-112317, CVE-2026-112318, CVE-2026-112319, CVE-2026-112320, CVE-2026-112321, CVE-2026-112322, CVE-2026-112323, CVE-2026-118380, CVE-2026-119079, CVE-2026-71199, CVE-2026-71200 | Client → libpq → Kerberos libraries libgssapi-krb5-2, libk5crypto3, libkrb5-3 and libkrb5support0, each 1.20.1-2+deb12u5 | 14 high IDs × four packages. KDC and administration service issues include denial of service, disclosure and integrity risk. No KDC role in the migration container. Resolve by absence from rebuilt image. |
| CVE-2023-2953                                                                                                                                                                                                                              | Client → libpq → libldap-2.5-0 2.5.13+dfsg-5                                                                             | LDAP null dereference. No directory login configured. Resolve by removal.                                                                                                                                   |
| CVE-2026-9538                                                                                                                                                                                                                              | Client wrapper → perl, perl-modules-5.36 and libperl5.36 5.36.0-7+deb12u4                                                | Remove three extra high occurrences. The base package finding remains above.                                                                                                                                |

## Runtime inventory and reproduction

Web runs Next 15.5.29 via production pnpm deploy and `next start` with compiled configuration and .next output. There is no separate standalone server target. API runs compiled Nest 11.2.10. Its deployed Prisma client peer brings Prisma CLI 6.19.3 and the corrected DeepmergeTS 8.0.0. The one-shot bootstrap needs tsx 4.23.15, esbuild and the generated Prisma engines. The broader migration deployment still contains Nest CLI and ESLint. These tools contribute no high or critical rows in this scan. Avoid deleting arbitrary virtual-store directories shared by runtime peers. A separately tested migration dependency closure would reduce inventory further. Bundled npm and psql were absent from executable lookup in all final targets. Removing a file in a later layer does not erase the parent layer.

Use the [offline scan procedure](04-container-security-remediation.md) with one local immutable image at a time. Save the inspection result before export and check its platform, labels and digest. Keep the private scanner directory out of Git. Generate the matching CycloneDX file from each JSON report.

```bash
docker image inspect "$image" --format '{{.Id}} {{.Config.User}} {{.Config.Labels}}'
docker history --no-trunc "$image" > "$work/$name.history"
# After the archive scan, with the JSON report under $work
docker run --rm --network none --user "$(id -u):$(id -g)" \
  -v "$work:/work:ro" aquasec/trivy:0.76.2 convert \
  --format cyclonedx "/work/$name.json" > "$work/$name.cdx"
```

The local evidence directory is `/tmp/c14a`. Prefixes are `cms-phase14-patched-` and `cms14a-rc-` (first rebuilt set) or `cms14a-final-` (final web) followed by the target name, with .id, .history, .json and .cdx files and shared db/metadata.json. These local vulnerability scans and inventories do not grant publication eligibility. The release workflow separately scans for secrets and vulnerabilities, generates provenance and requires authenticated attestations.

## Evidence checksums

All three final reports were compared by CVE, package, installed version and fixed version. Their high and critical sets are identical. The 87 starting occurrences across 21 IDs fell to 27 occurrences across six IDs. These are SHA-256 checksums of local evidence files. The inventory component count includes the operating system and application packages.

| Target                       | CycloneDX components | Vulnerability JSON                                                 | CycloneDX JSON                                                     |
| ---------------------------- | -------------------: | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| cms14a-rc-api                |                  279 | `0408999f85058939a269d436c1f763a68eaadc70621921d9af296fe9d05eeae2` | `9b738832432996c78c0f1180b4859d0e8f553de5abf6a17e7737bf58f0bb75c8` |
| cms14a-rc-production-migrate |                  570 | `20ded9450fc43aaa0618366a5aca059ecce4888e1840c3a8c90a7fc84863b6bc` | `1c75c2856416585bffa0aedacb49d6f7cfcc40df2ffdbdbc0b01375477eac76f` |
| cms14a-final-web             |                  159 | `3648beed32093fab89f21e35cc702968ffd3ee5d2e63f91f6330d1f4d79ed652` | `0e2a216ed4d8cdf22e184ed35aede6eddb8251c46818e80029bcc517eb9685b6` |
