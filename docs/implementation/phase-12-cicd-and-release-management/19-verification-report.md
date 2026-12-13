# Verification report

## Passed

- `pnpm install --frozen-lockfile` — passed, Node `v24.19.0`, pnpm `10.34.9`.
- `pnpm db:generate` and `pnpm db:validate` — passed.
- `pnpm check` — passed; Turbo reported 11 tasks successful. API unit tests: 73 passed; shared access tests: 5 passed; declaration verification: 1 passed; frontend suite: 8 test cases across 2 files. Production web and API builds, lint and type checks passed. Prettier reported the 24 preserved legacy formatting exceptions.
- `bash apps/api/scripts/verify-auth-browser.sh` — passed all 50 browser milestones in 3m43s on a fresh synthetic PostgreSQL `_test` database. All 33 historical migrations applied. The API and worker used the synthetic Daraja fixture. This rerun resolved the prior fixture-count mismatch on the compiled host target.
- `docker compose -p cms-ci-config -f compose.prod.yaml config --quiet` with synthetic paths, domain, subnet and digest-shaped image references — passed.
- `node --test test/release-manifest.test.cjs test/deployment-safety.test.cjs` — passed after manifest trust policy and deployment compatibility tests were updated.
- `bash -n infrastructure/deployment/*.sh apps/api/scripts/verify-auth-browser.sh` and YAML parsing via Python PyYAML — passed.
- `pnpm exec prettier --check .github/workflows/*.yml .github/dependabot.yml` — passed.
- `git diff --check` — passed after final workflow/test/documentation changes.

## Failed or incomplete

- `pnpm audit --prod --audit-level high` — reports one high advisory: `GHSA-ggr8-5vv4-36mx`, `deepmerge-ts@7.1.5`, reached through `apps/api > @prisma/client > prisma > @prisma/config`. Patched versions are `>=8.0.0`; no override was attempted because compatibility with the pinned Prisma 6 configuration was not established. The release workflow's high-severity gate remains blocking.
- `docker buildx build --platform linux/amd64 --target web ... --load` — compilation and production dependency assembly completed, but image export failed with `no space left on device`. Docker storage showed 8.5 MB free and the root filesystem at 100%. No pruning was done because the shared Docker cache belongs to the developer environment and only broad cache reclamation was available.
- A first fresh browser run passed 49 milestones but failed the worker reconciliation case because its process lacked the Daraja fixture hook. This defect was fixed; the subsequent complete 50-milestone rerun passed.
- `pnpm format:check` rerun after `pnpm check` passed encountered `spawnSync .../node EPERM` when run concurrently with other activity. The aggregate `pnpm check` itself passed the format gate.
- `actionlint` is not installed. YAML syntax was parsed, but this is not equivalent to actionlint or a hosted GitHub Actions run.
- GitHub hosted CI lookup could not reach GitHub. Trivy, standard/full integration suites, `verify:access`, distributed limits, image scans/runtime checks, Docker Compose/Nginx HTTPS, production database privilege checks, migration container behavior and rollback end-to-end behavior were not run.

The Docker build attempted only a local web image and did not publish. Test fixtures used synthetic values. No production infrastructure was accessed.

## Phase 13 carry-forward evidence

The current worktree passed actionlint 1.7.11 after replacing the unsupported `github.run_started_at` expression with a UTC build timestamp and resolving the pnpm setup action to the actual commit behind its annotated v4.2.0 tag. Independent `git ls-remote` comparisons with the upstream repositories confirmed checkout, setup-node, pnpm/action-setup, upload-artifact and attest. This validates workflow semantics and the references observed during the check. Hosted execution remains open.

A fresh production-only dependency audit reached npm and reported one high advisory for `deepmerge-ts` (GHSA-ggr8-5vv4-36mx). The security gate stays open. Phase 13 also reran all 50 browser milestones with compiled applications on the host and isolated Docker-managed PostgreSQL, Redis and capture-only SMTP. A scoped production-digest Nginx check passed on loopback TLS for private metrics routing and canary log exclusion. Fresh production images, actual release candidate runtime, fully containerized browser and complete production-like HTTPS/edge validation, end-to-end deployment and rollback failure injection, fresh release-candidate container assessments and hosted GitHub Actions runs remain outstanding. Trivy 0.76.2 refreshed its advisory database and scanned the pinned supporting images. It reported PostgreSQL 127 high and 4 critical finding rows, Redis 18 high, and Nginx 14 high. These are unresolved findings on supporting images and do not certify an application release.

In the subsequent Phase 13 pass, fresh AMD64 web, API and migration builds failed at legacy offline dependency packaging. The Dockerfile now uses pnpm's shared lockfile deployment and prefers cached packages. The corrected builds all loaded into local Docker. The API/worker image took 4m22s, same-origin web took 7m58s, and production migration took 5m39s while other checks ran. Artifacts were built from the uncommitted worktree with local tags. Published immutable release candidates and hosted workflow runs remain separate gates.

Trivy 0.76.2 scanned the local archives in 1m51s with advisory data dated December 10, 2026 at 13:11 UTC. Counts are finding rows across package and binary targets. Advisory triage and assessment of the eventual published release artifact remain open.

| Local image    | Build index SHA-256                                                | High | Critical |
| -------------- | ------------------------------------------------------------------ | ---- | -------- |
| API and worker | `45e3909fd77f89bb59b6daaa2837732925d4a96a374eadf8cefd0616d68ab011` | 66   | 5        |
| Web            | `a3dbbd3f0ec39c8a9e2e0d2bfe6ae5267aa4f2433a124f12e03b992a11bc7f97` | 65   | 5        |
| Migration      | `c4b920037841be76b0fbbaefdcf822d9cf63109c73d8626c687971753c17d4dd` | 146  | 3        |

The first fresh-image HTTPS run passed all four edge checks but timed out on the pharmacy invitation, which also blocked the downstream dispensing assertion. During that run Next.js emitted an invalid configuration warning from the generated CommonJS wrapper. The Dockerfile now emits an ES module so Next.js loads the intended settings. The web image rebuilt in 61 seconds. Trivy rescanned the replacement image with the same counts.

The rebuilt images then passed all 50 Chromium milestones over trusted loopback HTTPS, all four `verify-edge.sh` checks, and a direct Next.js runtime assertion for the configured Content Security Policy and removal of the framework identification header. The fixture used actual local web, API/worker and migration images with capture-only email, synthetic Daraja and a disposable `_test` database. The API and worker used the synthetic Compose overlay. The published immutable release candidate, hosted CI and end-to-end deployment and rollback failure injection remain open.

## Dependency advisory triage

The local API/worker and migration images both contain a transitive `deepmerge-ts@7.1.5` package. Read-only Docker probes with network access disabled verified package presence in both images. The API image's application entry point can resolve `@prisma/client`, while `prisma`, `@prisma/config` and `deepmerge-ts` are available only through nested dependency paths.

Source inspection located the merge call in Prisma 6.19.3's TypeScript and JavaScript CLI configuration loader. The migration image invokes that CLI using repository-owned configuration, including the database URL read as an environment string. The API and worker instantiate Prisma Client directly. This review found no request-to-configuration-loader path in the application source. The package remains present in the images and the high-severity release gate stays open. A compatible Prisma dependency update or an approved release disposition is still required. [GitHub advisory GHSA-ggr8-5vv4-36mx](https://github.com/advisories/GHSA-ggr8-5vv4-36mx)

## Phase 13A follow-up

The checked-in HTTPS launcher reproduced 50 browser milestones and all four edge checks with the actual local images pinned by digest. The separate runtime rehearsal exercised the shared deployment stage against real Docker and PostgreSQL with fixture state, while the production entry point retains its original manifest, attestations, backup, pull and image-label checks. Compatible runtime rollback and incompatible rollback checks provide complementary evidence. Published immutable artifacts, authenticated full deployment and rollback failure injection, hosted execution and security findings remain open. [Phase 13A report](../phase-13-monitoring-backups-and-reliability/24-final-closeout-report.md)

## Phase 14 follow-up

Authenticated CI verification of the Phase 14 starting revision found failures in dependency audit and PostgreSQL client setup for encrypted recovery. The [follow-up hosted runs](../phase-14-comprehensive-verification/27-final-verification-register.md#hosted-verification) passed all nine validation and both security jobs at `9fc1760`. The [Phase 14A local verification](../phase-14-comprehensive-verification/33-final-release-candidate-verification.md) adds 24 release tests and restricted SQL checks on revised local images. The uncommitted delta requires its own hosted proof. The authenticated publication and promotion chain remains open. See the [Phase 14 release assessment](../phase-14-comprehensive-verification/05-supply-chain-and-release-verification.md).

## Phase 14 follow-up

Authenticated GitHub Actions evidence is now available for `2b1e3977b05f941d758f6ef523542487402ca553`. The hosted validation run passed eight jobs, including the compiled-host Chromium regression, and stopped the encrypted-recovery job at PostgreSQL 16 client installation. The source-security run passed its secret and infrastructure job and failed dependency audit with one high and five moderate advisories. The worktree pins the recovery job to the Ubuntu 24.04 runner. The change needs its own hosted result.

Phase 14 reran the 24 deployment, release-manifest and host-recovery checks and the small encrypted recovery rehearsal locally. Authenticated publication, attestation-led deployment and rollback, and final security disposition remain open. The Phase 12 verdict remains `PHASE_12_PARTIALLY_COMPLETE`. See the [Phase 14 release evidence](../phase-14-comprehensive-verification/05-supply-chain-and-release-verification.md) for commands, timing and links to both hosted runs.
