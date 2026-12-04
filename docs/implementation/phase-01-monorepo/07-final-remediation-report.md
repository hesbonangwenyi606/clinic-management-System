# Phase 1B final remediation report

## Approved policy and verifier correction

The approved department-level matrix is identical for standalone CLINICIAN_1, CLINICIAN_2 and CLINICIAN_3. Patient scope, clinician responsibilities and response fields remain for Phase 2 review.

| Operation                                                                            | CLINICIAN_1               | CLINICIAN_2               | CLINICIAN_3               |
| ------------------------------------------------------------------------------------ | ------------------------- | ------------------------- | ------------------------- |
| Read TRIAGE, CLINICAL and RECOVERY                                                   | Allow                     | Allow                     | Allow                     |
| Read CATERING through the care endpoint                                              | Deny                      | Deny                      | Deny                      |
| Create or amend TRIAGE and RECOVERY with only the clinician role                     | Deny                      | Deny                      | Deny                      |
| Create clinical notes and lab requests, read lab results, prescribe and read stock   | Allow                     | Allow                     | Allow                     |
| Change visit status                                                                  | Existing transition rules | Existing transition rules | Existing transition rules |
| Dispense, read restricted financial data, invoice, record payment or reverse payment | Deny                      | Deny                      | Deny                      |

Originally `notes.every(note => ['CLINICAL', 'RECOVERY'].includes(note.department))` rejected the correct TRIAGE fixture and could pass on an empty array. The [verifier](../../../apps/api/scripts/verify-access.cjs) now uses a fixed owner-approved list independent of the production policy module. It checks unfiltered department visibility, exact scoped fixture IDs and departments, CATERING exclusion, and server denial of an explicitly filtered CATERING request. It tracks the IDs of clinical notes created by earlier test cases and requires those too. It uses real HTTP requests against the local Nest API. Each authenticated identity is checked for its expected role and empty additional-role list.

For each clinician, the verifier sends valid triage/recovery create and amendment requests, dispense, invoice creation, cash payment, reversal and stock creation requests. It also checks restricted lists. The operation to update an assessment is append-only amendment. The current API has no in-place care update route. Synthetic TRIAGE and RECOVERY fixtures are assigned historical authorship before amendment probes so the denial independently establishes the missing department grant. Snapshots cover care records and amendments, prescription, stock and movements, invoices and payments/reversals, and visit state. Positive controls confirm specific known lab results and stock, clinical note and lab creation, prescribing and allowed visit transitions. The existing receptionist, administrator and employee checks remain in the script.

The first Phase 1B run stopped on the extra, authorized clinical note created by the preceding role. Capturing those exact IDs corrected test sequencing without adapting expectations to the policy response.

## CI and developer commands

The new `access-verification` job uses a separate PostgreSQL service with database `cms_access_test`, frozen installation and the pinned toolchain. It deploys migrations, builds the API through Turbo, starts the compiled API with an ephemeral JWT secret, waits for readiness, runs the uncached access verifier, and stops the process. SMTP and M-Pesa credentials are absent or explicitly disabled. GitHub Actions owns the disposable service lifecycle. The integration job remains separate.

Prefer `pnpm exec turbo run build --filter=@cms/api` and `pnpm exec turbo run typecheck --filter=@cms/api`. README now documents `pnpm db:generate` before direct API build and typecheck in a clean checkout. Prisma generation stays ordered by Turbo. No framework versions, production source, schema, history or workspaces changed.

## Verification

The final run used Node 22.23.5, pnpm 10.34.9 and a clean Linux checkout. The checked-in integration and access workflow commands ran locally against separate databases on an isolated PostgreSQL 16.15 Alpine container bound to loopback. Both databases ended in `_test` and used explicit opt-in. The access DB returned zero users, patients, visits, stock items and audit rows following cleanup, before the container and anonymous volume were removed.

| Check                                 | Command                                                                                          | Result       |        Wall time | Evidence                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------ | ---------------: | --------------------------------------------------------------------------------------------------------- |
| Clean install                         | `pnpm install --frozen-lockfile`                                                                 | PASS         |           3.74 s | Populated pnpm store, clean dependencies                                                                  |
| Prisma generation                     | `pnpm db:generate`                                                                               | PASS         |           4.22 s | API-local Prisma client                                                                                   |
| Prisma validation                     | `pnpm db:validate`                                                                               | PASS         |           3.30 s | Original schema validated                                                                                 |
| Lint                                  | `pnpm lint`                                                                                      | PASS         |           6.38 s | Eight documented web warnings and zero errors                                                             |
| Formatting                            | `pnpm format:check`                                                                              | PASS         |           6.64 s | 69 grandfathered files, one fewer after formatting the verifier                                           |
| Typecheck                             | `pnpm typecheck`                                                                                 | PASS         |          45.76 s | Both applications and declaration drift check. This run built Next on a cache miss                        |
| Safe tests                            | `pnpm test`                                                                                      | PASS         |          15.52 s | 60 original API tests and four access parity checks                                                       |
| Build                                 | `pnpm build`                                                                                     | PASS         |           3.45 s | Both application builds verified in task prerequisites, then restored from local cache in this invocation |
| Workspace gate                        | `pnpm check`                                                                                     | PASS         |          19.26 s | 10 tasks passed on the final tree                                                                         |
| PostgreSQL integration                | `pnpm db:deploy` and `pnpm test:integration:full`                                                | PASS         |          18.12 s | 2 existing scenarios, using `cms_test`                                                                    |
| Access setup                          | `pnpm db:deploy` and filtered Turbo API build                                                    | PASS         | 3.81 s + 10.54 s | Separate `cms_access_test` database, all 24 migrations                                                    |
| Live access                           | Workflow readiness, `pnpm verify:access`, process cleanup                                        | PASS         |           5.84 s | 180 live HTTP checks, including 27 per clinician and 16 denials in each role's matrix                     |
| Git diff / unchanged API and database | `git diff --check` and `git diff --exit-code HEAD -- apps/api/src apps/api/prisma apps/api/test` | PASS         |             <1 s | API production source, schema, migrations, seeds and original API tests unchanged                         |
| Hosted CI                             | GitHub Actions job                                                                               | NOT_VERIFIED |                — | Workflow steps executed locally only                                                                      |
| Native Windows                        | PowerShell/toolchain execution                                                                   | NOT_RUN      |                — | Linux host                                                                                                |

The non-test database guard rejected a loopback URL before opening a connection. Workspace enumeration returned exactly the three approved packages and the private root. The root has only `pnpm-lock.yaml`. All denied-mutation snapshots were unchanged. The original and final API service counts are 60/60. Shared access remains four parity checks plus one declaration check. PostgreSQL integrations remain 2/2. The live suite previously stopped at the clinician read assertion. The final suite reaches completion with 180 passing status checks and accompanying fixture/side-effect assertions. Next emitted existing-source Autoprefixer compatibility warnings for `end` values in `globals.css` and related webpack cache serialization notices. The web build completed.

## Git synchronization and recommended commits

A fresh fetch left `main` at `d3f9078`, zero ahead and one behind `origin/main` at `d909a8f`. The incoming commit changes only README. Retain legitimate upstream documentation on inpatient flow, patient archive behavior and the patient API. Reconcile its clinician overview with the approved policy and retain the local monorepo guidance. Rewrite the incoming statements claiming customized menus grant department data, reports or inpatient access. Assigned roles govern backend access, while menus govern presentation within authorized scope.

The following are commands for owner review and later execution. This phase ran only read-only Git inspection and fetch. Keep the pre-existing IDE and audit files outside the implementation groups. Review each staged diff before committing.

```bash
git status --short --branch
git fetch origin
git log --left-right --oneline HEAD...origin/main
git diff HEAD..origin/main -- README.md
git switch -c review/phase-01

git add -- package.json package-lock.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json .node-version apps/api/package.json apps/web/package.json apps/api/prisma.schema.config.ts
git diff --cached --check
git commit -m "build: migrate clinic workspace to pinned pnpm and Turbo"

git add -- packages/access
git diff --cached --check
git commit -m "test(access): preserve shared policy and declaration parity"

git add -- .editorconfig .prettierrc .prettierignore .prettier-baseline.json .gitignore scripts/check-format.cjs apps/api/eslint.config.mjs apps/web/eslint.config.mjs apps/web/src/app/employees.tsx apps/web/src/app/operations.tsx apps/web/src/app/page.tsx
git diff --cached --check
git commit -m "chore: add application lint and repository formatting gates"

git add -- Dockerfile compose.yaml .dockerignore .env.example apps/web/.env.example apps/api/scripts/initialize.cjs scripts/database-backup.cjs scripts/verify-database.cjs
git diff --cached --check
git commit -m "build: migrate local containers and database tooling"

git add -- .github/workflows/ci.yml apps/api/scripts/verify-access.cjs
git diff --cached --check
git commit -m "ci: verify clinician authorization on disposable PostgreSQL"

git add -- README.md AGENTS.md docs/implementation
git diff --cached --check
git commit -m "docs: record monorepo validation and authorization closeout"

git worktree add -b integration/phase-01 ../cms-phase01-integration origin/main
git -C ../cms-phase01-integration cherry-pick origin/main..review/phase-01
```

If the README cherry-pick conflicts, compare `git show origin/main:README.md` and `git show review/phase-01:README.md`. Edit `../cms-phase01-integration/README.md` against the verified behavior, then run `git -C ../cms-phase01-integration add -- README.md` and `git -C ../cms-phase01-integration cherry-pick --continue`. Rerun the gates in the integration worktree before proposing upstream integration.

## Remaining risks and external verification

Hosted GitHub Actions and native Windows were not executed. Prior Linux Docker and synthetic browser evidence remains in the Phase 1 and 1A reports. The browser registration payment path remains outside this verification. DEP-01 and the historical advisory set remain open. SEC-01, other clinical and database integrity issues, privacy findings and production infrastructure gates remain open separately. This work approves only the department-level matrix. It does not establish patient-level isolation, field-level authorization or readiness for production data.

## Phase status

The mandatory local engineering gates and the previously failing authorization verification passed. Phase 1 is complete locally and ready for separately approved Phase 2 work. Hosted CI and native Windows evidence remains outstanding. No Phase 2 implementation, commit, push or deployment was performed.
