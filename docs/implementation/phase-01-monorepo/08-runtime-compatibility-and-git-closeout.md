# Phase 1C runtime compatibility and Git closeout

Phase 1C verifies the existing three-workspace application on Node.js 24.19.0 on Linux x64 and in the Debian Bookworm containers. The previous exact Node.js 22.23.5 engine rejected the developer’s installed Node.js 24.19.0 before installing any dependencies. The root now accepts `>=24.19.0 <25` with strict engine validation. Node.js 24.19.0 is the reproducible developer, CI and Docker pin. pnpm remains 10.34.9 and Turborepo remains 2.11.13. The [Phase 1B results](07-final-remediation-report.md) retain their Node.js 22.23.5 evidence.

## Compatibility and configuration

The frozen lockfile and all application and shared-package dependency versions are unchanged. The host install took 3m 49.2s, including fetching uncached packages. An initial attempt reached a read-only sandbox store and succeeded with access to the existing store. The pnpm build-script allowlist remains in effect. Prisma Client generation runs explicitly.

Reviewed Linux install metadata for 607 unique package versions. Of those, 396 declare a Node engine and all 396 accept Node.js 24.19.0. The locked platform variants include one exception, optional `@img/sharp-win32-ia32@0.35.5`, which declares `^20.9.0`. It is excluded on Linux x64. Native Windows, including 32-bit Sharp behavior, remains unverified.

| Package or subsystem                                              | Declared Node.js requirement and observed evidence                                                                                                                                                                            |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js 15.5.29 and React / React DOM 19.3.1                      | Next accepts `^18.18.0 \|\| ^19.8.0 \|\| >=20.0.0`. React declares `>=0.10.0`. React DOM supplies no Node engine. Production build and browser workflows passed.                                                              |
| NestJS core 11.2.10, bcryptjs 3.0.3 and Nodemailer 10.6.1         | Nest and Nodemailer require Node.js 20 or newer. bcryptjs supplies no Node engine. Nest built and ran, and synthetic password hashing and login passed. SMTP delivery was disabled.                                           |
| Prisma and Prisma Client 6.19.3                                   | Both published manifests declare `>=18.18`. The v6 upgrade guide predates the tested Node.js 24 combination. Generation, schema validation, 24 migrations and PostgreSQL queries passed locally and in the production images. |
| PostgreSQL client                                                 | The application uses Prisma’s native query engine. There is no separate direct JavaScript PostgreSQL driver in the lockfile. PostgreSQL 16 connectivity and transactions passed.                                              |
| TypeScript 5.9.3, ESLint 9.39.4 and Prettier 3.8.3                | TypeScript requires `>=14.17`, ESLint accepts `^18.18.0 \|\| ^20.9.0 \|\| >=21.1.0`, and Prettier requires `>=14`. Typecheck, declaration, lint and format gates passed.                                                      |
| Linux SWC 15.5.29, Sharp 0.35.5, esbuild 0.28.2 and tsx 4.23.15   | The four package engines accept Node.js 24. The SWC binding loaded, Sharp encoded a PNG, esbuild transformed TypeScript, and tsx ran the synthetic Docker seed.                                                               |
| pnpm 10.34.9, Turborepo 2.11.13 and the built-in Node test runner | Frozen installation, Turbo task execution, cache hits and Node test execution passed. The API unit runner uses Node.js 24’s canonical `--test-isolation=none` spelling.                                                       |

The compatibility assessment uses installed, pinned package manifests and observed behavior on the tested host and images. [Prisma v6 upgrade guide](https://docs.prisma.io/docs/guides/upgrade-prisma-orm/v6) · [Official Node Docker images](https://hub.docker.com/_/node)

- `.node-version` pins 24.19.0 and the root `package.json` sets the supported range. The three private workspace manifests share the root install policy. The existing TypeScript Node type definitions are retained.
- `apps/api/package.json` uses the canonical test flag and retains the test discovery, reporter and in-process execution.
- `Dockerfile` pins `node:24.19.0-bookworm-slim` at the official manifest digest `sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df`. The image reported Node.js 24.19.0 and Corepack 0.35.0.
- Both jobs in `.github/workflows/ci.yml` already select `.node-version` and inherit the change. The workflow and Compose ports, volume configuration and lifecycle remain as checked in.
- The README records the current runtime and was formatted with Prettier 3.8.3. The active roadmap, architecture decisions, developer migration guide and completion report reference the current policy. Historical verification reports and production audit documents retain their original evidence.

## Git recovery

The interactive rebase had one unmerged index entry, `README.md`, at the sixth and final commit. The working copy already reconciled both sides and had no conflict markers. The resolution preserved inpatient workflows, patient editing, deletion and archiving, patient API endpoints, employee administration, workspace and Docker instructions, clinician verification and SEC-01. It describes assigned roles and API enforcement as authoritative and menu settings as navigation controls.

The README was staged by path and the rebase continued, producing documentation commit `e046e0c` on `charles-dev-changes`. All six commits are descendants of `d909a8f`, which matched the current remote `main` tip at inspection. There are no unmerged paths. The runtime changes are separate and unstaged, and `.idea/` remains untracked. The remote had no `charles-dev-changes` branch at inspection. Hosted CI on the runtime change is pending publication and execution.

## Engineering verification

| Check                                   | Result and duration                                              |
| --------------------------------------- | ---------------------------------------------------------------- |
| Frozen install                          | PASS in 3m 49.2s                                                 |
| Workspace resolution                    | PASS with `@cms/api`, `@cms/web` and `@cms/access` plus the root |
| `pnpm db:generate` / `pnpm db:validate` | PASS in about 3s / 1s                                            |
| `pnpm lint`                             | PASS in 2.63s of Turbo execution, eight existing web warnings    |
| `pnpm format:check`                     | PASS in about 4s, 69 existing grandfathered files                |
| `pnpm typecheck`                        | PASS in 30.40s of Turbo execution, including a cold web build    |
| `pnpm test`                             | PASS in 9.14s of Turbo execution, 60 API tests and access parity |
| Cold / warm `pnpm build`                | PASS in 31.99s / 1.96s of Turbo execution with a dedicated cache |
| `pnpm check`                            | PASS, including format, build, lint, typecheck and tests         |
| `git diff --check`                      | PASS                                                             |

The warm build hit both application caches and executed fresh, uncached Prisma generation. Both application production builds succeeded. The Next.js build reproduced the existing Autoprefixer and lint notices. The Phase 1B counts hold at 60 API unit/service tests, four shared access checks and one declaration check. The warning total and format exceptions match Phase 1B. Install durations reflect different store coldness, so they are unsuitable as a performance comparison.

## PostgreSQL and authorization

All database work used isolated PostgreSQL 16, verified `_test` database names, synthetic fixtures, `CMS_TEST_DATABASE=true`, and disabled mail and payment providers. The existing CI-equivalent commands ran locally.

| Check                              | Result                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| Integration database migration     | 24 applied in 4.58s                                                            |
| `pnpm test:integration`            | 2/2 passed in 15.51s                                                           |
| `pnpm test:integration:full`       | 2/2 passed in 14.70s, same suite through the full alias                        |
| Separate access database migration | 24 applied in 3.27s                                                            |
| `pnpm verify:access`               | 180 HTTP checks in 7.00s, including 27 for each standalone clinician role      |
| `node scripts/verify-database.cjs` | 24 migrations and 2/2 scenarios in 17.11s, with test database cleanup verified |

The integration scenarios covered HTTP authorization, amendments, reversals and concurrent bed assignment, plus the patient-to-discharge workflow, rollback and concurrent payments. The live verifier matched the Phase 1B count and checked exact TRIAGE, CLINICAL and RECOVERY fixtures, CATERING denial, triage and recovery write and amendment denials, authorized clinical notes, lab requests and prescribing, and restricted dispensing and finance. Denied mutations left the monitored database state unchanged. The verifier also checked role changes on existing sessions.

## Docker and browser verification

The API, migration and web targets built in 94s, 38s and 45s respectively. Each ran Node.js 24.19.0 as UID 1000. The workspace layer completed the frozen install. An isolated Compose project used the production images and its own `cms_database` volume. The migration container applied 24 migrations and seeded a synthetic administrator. The API readiness endpoint returned ready, and an in-container Prisma fixture script verified the database target and wrote synthetic records. API and web used the existing loopback bindings on 3001 and 3000. Both stopped in 0.72s with exit code 0. The test project’s containers, network, database volume and temporary application image tags were removed.

Chromium 158.0.8127.107 with Playwright Core 1.65.2 ran the smoke in 8.65s. All three synthetic roles signed in, reached the dashboard and signed out. Reception searched for a synthetic patient and opened a visit through the UI (HTTP 201). A receptionist browser session received HTTP 403 for clinical department records. The standalone clinician browser session received HTTP 200 for the clinical list and visit chart and HTTP 403 for CATERING. After logout, each session received HTTP 401 from `/auth/me`. Browser requests were restricted to the two local application origins.

## Dependency audit

Registry audits returned the same 11 advisory IDs as Phase 1, with zero new or resolved IDs. The full audit found four high and seven moderate advisories. The production report found four high and two moderate across PostCSS via Next.js and deepmerge-ts and effect via Prisma. The remaining five are development-only findings in glob, minimatch and Terser via Nest CLI tooling. No upgrades were applied. DEP-01 remains open. [Phase 1 advisory IDs](04-verification-report.md#dependency-evidence)

## Outstanding work and rollback

Hosted CI and native Windows remain unverified. SEC-01 patient confidentiality and field-level authorization, clinical workflow integrity, authentication hardening, DEP-01, production infrastructure security, backup and disaster recovery, and privacy and clinical acceptance remain open. The [active roadmap](../IMPLEMENTATION_ROADMAP.md) governs production release.

To compare against the previous runtime, use a separate checkout at `e046e0c`, select its pinned Node.js 22.23.5, and run the frozen install and quality gate there with fresh dependency and cache directories. After publication, any rollback should revert only the dedicated runtime commit, use the restored pins, rebuild the images and rerun the checks. The runtime change requires no Prisma migration rollback or database volume changes.

Phase 2 entry requires owner review and publication of the dedicated runtime commit, successful hosted validation and access jobs for that commit, and separate approval of the SEC-01 implementation scope. Begin with the approved clinician department matrix and explicit patient-scope and field-level response acceptance criteria.
