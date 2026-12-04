# Testing and verification

Baseline used the existing installed npm tree with Node 24.19.0/npm 11.17.0. CI specifies Node 22. No migration, data change, external notification, provider transaction or deployment was performed. Tests were selected by code inspection.

| Command | Result |
|---|---|
| `git status --short --branch`, `git rev-parse HEAD`, `git diff --check`, `npm ls --depth=0` | Baseline clean on main. Commit d3f90784a94ad20da5c1183a79c880b963d1ea74. Workspace dependencies resolve |
| `npm test` | Nest compiled and all 3 file-level results passed, 0 failures and 0 skips, 4.64s test runner. Source has 60 test declarations across those files. Runner output reports file totals |
| `cd apps/api && node --test --test-isolation=none --test-reporter=spec test/*.test.cjs` | 60 tests passed, 0 failed, 0 skipped, 6.35s. Counts individual tests |
| `cd apps/api && node --test --experimental-test-coverage --test-reporter=tap test/*.test.cjs` | 3 files passed, 19.98s. Loaded compiled modules only, 79.62% lines, 64.75% branches and 61.90% functions. Full application coverage is unknown. A first attempt overlapped with build and failed 2 files. That attempt's partial coverage was discarded. Exact cause was unverified |
| `npm run typecheck` | Passed both workspaces |
| `env NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_API_URL=/ npm run build` | Passed API and optimized web builds. Next emitted static shell, 132 kB first-load JS for /, 103 kB shared. No browser performance inference |
| `env DATABASE_URL=postgresql://audit:audit@127.0.0.1:1/audit npm exec --workspace @cms/api -- prisma validate` | Schema valid with placeholder URL, no connection |
| Migration source inventory and review under `apps/api/prisma/migrations` | 24 migrations inspected as files, no application or database upgrade rehearsal |
| `docker compose --env-file .env.example config --quiet` | Example alone fails required password interpolation |
| `POSTGRES_PASSWORD=audit-placeholder docker compose --env-file .env.example config --no-env-resolution --quiet` | Structural validation passed with dummy password. Service environment and runtime not validated |
| `npm audit --json --fetch-retries=0` | Sandbox DNS failed. Escalated rerun reported 5 high, 5 moderate, 0 critical. Reported dependency entries can include parent packages. No exploitability conclusions |
| `npm audit --omit=dev --json --fetch-retries=0` (registry access approved) | 5 high, 1 moderate, 0 critical in the prod dependency graph. Reported entries include Prisma, @prisma/config, deepmerge-ts, effect, Next and PostCSS. Review the separate runtime and migration image contents before assigning reachability |
| `git ls-files '.env*' '*.pem' '*.key' '*.p12' '*.pfx'`; `git grep -IlE 'BEGIN [A-Z ]*PRIVATE KEY\|gh[pousr]_[A-Za-z0-9]{30,}\|AKIA[0-9A-Z]{16}' -- . ':!package-lock.json'` | Only tracked .env.example by filename, no matches in limited name-only content check. No comprehensive scanner installed |
| Formatting and lint | No dedicated root or workspace scripts or ESLint/formatter configuration in tracked inventory. Next's production build completed its combined lint/type stage |
| Database integration | No verified disposable migrated clinic database. Existing Docker services belong to separate workloads. Test scripts have opt-in and name guards. User forbade applying migrations during this audit |
| Browser E2E, load, live provider, external ingress, disaster recovery | Unverified. No tracked browser automation, no authorized synthetic staging deployment |
| Container security scan | Trivy unavailable. See infrastructure audit for image-build evidence |

**QA-01** · Lead architect · Verification · P1 · VERIFIED_PARTIAL · 2–5 days for first automated gate · Depends on the scoped API and staged images. `apps/api/test/*.test.cjs`, `apps/api/test/*.integration.cjs:10–17`, `.github/workflows/ci.yml:6–30`, and `apps/web/package.json:5–9` show service and PostgreSQL/HTTP coverage but no browser or deployment verification. Release-blocking regressions can escape checks. Accept with disposable DB and browser gates, per-role negative assertions and concurrency scenarios, all run on the same digest used for staging. Use Node's test runner and existing HTTP test pattern for integration. Add Playwright for browser acceptance if approved. No Supertest migration necessary.

## Acceptance on a disposable environment

Provision a fresh PostgreSQL instance from an empty data directory with a limited test credential, explicit test-only endpoint and name ending in `_test`, and a documented teardown owner. Confirm that no live endpoints or restore volumes are mounted. Authorize migration rehearsal separately. Run the declared integration script under `CMS_TEST_DATABASE=true`. Extended integration is already included by the glob. Stub provider calls and capture email locally with delivery disabled to external addresses.

1. A super administrator provisions department accounts, verifies temporary credential expiration and forced change, then confirms role refresh and revocation across sessions.
2. Reception registers two synthetic patients and opens an outpatient visit. Confirm duplicate identity policy and minimum necessary field visibility.
3. Triage records observations. Clinician reviews, documents and requests a test. A lab technician finalizes it. Record an amendment and assert the original and corrected result remain attributable and distinguishable.
4. Clinician prescribes with dose, route and interval appropriate to test fixtures. Pharmacy dispenses. Assert one movement, expiry enforcement and correct remaining quantity across simultaneous requests.
5. Billing creates charges, then records a simulated partial and final payment. Verify reference uniqueness, concurrent balance checks, reversal and reconciliation. Keep live rails disabled.
6. Complete an outpatient encounter and independently exercise admission, transfer, cancellation and discharge; assert consistency among status, admission and occupancy.
7. Compare Nairobi-period reports, movements and receipts against ledger fixtures. Sign into the patient portal as both patients; assert own data scope, archived account denial and no record exposure after logout. Inspect the audit event chain and field redaction.
8. Repeat under scoped receptionist, clinician, lab, pharmacy, cashier and delegated administrator identities. Assert finance and clinical exclusions by payload, object ownership, administrative role ceilings, disabled/in-flight sessions and duplicate/failed operations.

The clinical lead and care teams approve clinical assertions. Finance owns reconciliation and report acceptance. Security owns role assertions and negative tests. Operations owns post-deploy smoke tests. Start from external TLS, HTTP redirect, private ports, headers, health, cookie attributes and static assets. Verify a permitted and forbidden test operation under staging identities. Record image digest, timestamp and rollback trigger. Production smoke checks use read-only probes or preapproved isolated synthetic workflows.
