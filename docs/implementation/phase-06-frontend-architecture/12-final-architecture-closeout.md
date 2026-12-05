# Phase 6A architecture closeout

Work continued on `charles-dev-changes` at `35cb7df16d38ea5bcaa8da5bba060b88112d1666` with the earlier Phase 6 changes in the working tree. The Phase 6 reports preserve their original measurements and browser results. Node 24.19.0 and pnpm 10.34.9 were used. The three application and access workspaces remain unchanged.

## Architecture and responsibility inventory

The old client workspace managed identity, sign-in challenges, email fragments, account settings, the staff sidebar, route selection, dashboard, directory queries, visit forms, registration, consultation payments, department queues and patient portal rendering. The route split assigns these responsibilities to the following owners.

| Route or responsibility                                                                                                                                            | Owner                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `/`, `/login`, `/activate`, `/verify-email`, `/forgot-password`, `/reset-password`                                                                                 | `app/(auth)` and `features/auth/auth-screen.tsx`                                                                     |
| Cookie-backed identity and account notifications                                                                                                                   | `features/auth/session-provider.tsx`                                                                                 |
| Persistent role-aware staff chrome                                                                                                                                 | `app/(staff)/layout.tsx` and `features/workspace/staff-shell.tsx`                                                    |
| `/dashboard`                                                                                                                                                       | `features/dashboard`                                                                                                 |
| `/patients`, `/visits`, chart and visit actions                                                                                                                    | `features/patients` and `features/visits`                                                                            |
| Registration and consultation attempt continuity                                                                                                                   | `features/consultation`; a staff account-scoped presentation slot retains the controller across work-area navigation |
| `/triage`, `/clinical`, `/laboratory`, `/pharmacy`, `/prescriptions`, `/inventory`, `/recovery`, `/catering`, `/appointments`, `/billing`, `/accounting`, `/audit` | Explicit routes delegate to `features/departments` and reuse its operational tables                                  |
| `/admissions`                                                                                                                                                      | Department entry and `features/admissions`                                                                           |
| `/employees`, `/reports`                                                                                                                                           | Independent entries and `features/employees`, `features/reports`                                                     |
| `/portal`                                                                                                                                                          | `app/(patient)` and `features/portal`                                                                                |

The server still authorizes every request. The layouts gate mounting data features based on the API identity. Patient detail and encounter dialogs remain in the desk. Their existing placement preserves selected records and avoids introducing patient identifiers into new URLs.

## Design system and state

The staff chrome keeps the existing theme and layout selectors. Nested dialogs handle Escape only on the active dialog and restore focus to their opener. The Button and the new lab result form use the frontend-local UI primitives, React Hook Form and a Zod schema matching the existing result contract. The dashboard and desk use account-scoped TanStack Query reads with request cancellation and explicit invalidation after visit and payment operations. The dashboard omits the patient directory fetch. The department mutation guard retains drafts on errors. A conflict refreshes the current queue while keeping record forms mounted if the query already has data. The care table keeps its filtered input stable and uses manual pagination with the existing API. This fixed the repeated render reset that stalled forms on the clinician route. Existing tables and locally managed feature state remain where a conversion would add no clear benefit.

## Security review

The signed-in identity comes from the existing API cookie. The portal supplies no patient selector to its API request. Logout and account changes clear the query client. The HTTP client refuses to return responses from a previous identity generation, including responses whose JSON decoding was pending during the switch. The two passive polling paths remain non-renewing. PostgreSQL tests cover successful consultation and reception-alert requests, active renewal and rejection of expired or revoked sessions.

Independent review found that the first split would lose a consultation attempt on staff navigation. The account-scoped consultation region retains its controller and attaches the same component instance to the active desk. The reviewer also identified that browser cookie writes are outside the JavaScript generation guard. Prior sessions are invalidated by the API on explicit logout. Email-link completion continues to clear local identity; verification and activation endpoints retain their existing cookie behavior.

## Verified regressions

The standard and full PostgreSQL suites each passed 19 tests in 32.1 and 38.4 seconds. Live authorization passed all 233 checks, including 53 confidentiality assertions and equivalent clinician access across the three clinician roles. NestJS registered 72 routes. Disposable PostgreSQL applied all 26 migrations.

## Engineering and container evidence

| Check                                            | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frozen install, Prisma generation and validation | Passed in 1.5 s, 4.7 s and 3.3 s.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Lint and formatting                              | Passed in 6.0 s and 7.8 s. Web ESLint has zero findings. The Next plugin is registered where the Next build checks for it, and its recommended rules remain restricted to source files.                                                                                                                                                                                                                                                                                                          |
| Typecheck, tests and build                       | Passed in 41.9 s, 11.1 s and 2.7 s for the individual runs. The build used cache. A subsequent forced web build took 44.6 s. Tests covered 67 API, five shared access cases, one declaration verification and seven frontend cases.                                                                                                                                                                                                                                                              |
| PostgreSQL and authorization                     | Both integration entry points passed 19 tests. The authorization verifier passed 233 checks, including 53 confidentiality checks. No schema or migration files changed.                                                                                                                                                                                                                                                                                                                          |
| Dependency audit                                 | Six existing advisory IDs, with one production path through Prisma configuration and `deepmerge-ts`. Phase 6A added no dependency.                                                                                                                                                                                                                                                                                                                                                               |
| Images and isolated Compose                      | API, web and migration built normally in 6 min 30 s. The final web image rebuilt in 84.6 s. The final stack started in 18.8 s on a disposable `_test` database. All 26 migrations applied. API and web ran as UID 1000, reported healthy and shut down with exit code 0. Real messages were captured locally by Mailpit. All 24 Chromium scenario milestones passed inside the normal Compose environment in 97.3 s of browser execution. Only the isolated verification resources were removed. |
| Compiled-host Chromium                           | All 24 scenario milestones passed in 106.2 s of browser execution and 123.4 s including disposable setup.                                                                                                                                                                                                                                                                                                                                                                                        |
| Hosted CI                                        | No hosted run exists for this unstaged revision.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Browser evidence

Chromium exercised the following on the compiled application with disposable PostgreSQL and Mailpit.

| Workflow                                | Role                                           | Actual UI action and result                                                                                                                                                                                                                                      |
| --------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication                          | Administrator, staff, patient                  | Passed TOTP enrollment and challenge, protected access, actual invitation activation, verification and password-reset links, rejection of the old password, new-password sign-in, password change, cross-tab logout and revocation.                              |
| Patient desk                            | Receptionist                                   | Passed registration, search, administrative detail and demographic edit, visit creation, and consultation preview retained during navigation. No payment provider was called.                                                                                    |
| Direct route access and cache isolation | Receptionist and patient                       | Passed direct forbidden navigation without the department request, browser history, portal refresh, ownership and same-browser switching in both directions.                                                                                                     |
| Laboratory                              | Administrator                                  | Passed opening a synthetic requested order, finalizing a result through the form and using the amendment form.                                                                                                                                                   |
| Clinician chart and writes              | Clinician 1                                    | Passed opening an authorized chart and viewing triage, clinical note entry, laboratory order, prescription and visit transition. The patient and triage prerequisites came from the disposable API. The authorization verifier covers all three clinician roles. |
| Financial and report workflows          | Cashier, accountant and administrator          | Passed invoice creation, manual cash receipt, authorized reversal, expense, CSV and PDF download. No live M-Pesa configuration.                                                                                                                                  |
| Laboratory and stock workflows          | Laboratory technician and pharmacist           | Passed finalization, ordinary-edit removal and amendment. Passed dispensing once, verified stock decreased from 20 to 17, adjusted to 19 and confirmed the movement history. A laboratory order, prescription and medicine batch were prepared with the API.     |
| Inpatient, recovery and catering        | Clinician 1, recovery nurse and catering staff | Passed admission, transfer, availability of the previous bed, discharge and confirmed discharged visit status. Passed actual recovery and catering entries. Beds and an eligible visit came from API fixtures.                                                   |
| Appointments and employees              | Administrator                                  | Passed creation and attended status, account provisioning, replacement invitation captured by Mailpit, and additional role assignment.                                                                                                                           |
| Laboratory and appointment filters      | Administrator                                  | Passed populated All statuses and individual filters, reload and reset. Records were prepared with API fixtures.                                                                                                                                                 |

The keyboard check verified visible focus and sorting. The chart test verified nested dialog Escape handling and focus restoration. An intercepted 409 verified a stock adjustment draft survives a real queue refetch. The successful stock adjustment used the API normally. Chromium reported zero document overflow for authentication, portal, dashboard, patient desk, laboratory, pharmacy, admissions and billing at 375, 768, 1024, 1440 and 1920 pixels after fixing the dashboard grid. The initial dashboard measurements exceeded viewport width by 331 pixels at 375 and 167 pixels at 768. The responsive check measures the visible state after shell mounting. It does not wait for every query on every screen. Keyboard checks and native dialog behavior are practical checks and do not establish formal accessibility compliance.

The browser opening and activation steps used captured Mailpit messages. The chart workflow used API fixtures for the patient, visit and triage record. Attestation is limited to actions that reached their assertions.

The normal image build reports 103 kB shared first-load JavaScript, with route totals of 153 kB for the auth root, 142 kB for the dashboard, 149 kB for the patient desk, 201 kB for common department routes and 125 kB for the portal. Phase 6's earlier 103 kB route-entry figure excluded its subsequently loaded workspace. Chromium resource timings used warm navigations, so their transfer bytes cannot establish a cold-load improvement.

## Local verdict

`PHASE_06_LOCAL_COMPLETE`. WEB-01 is verified locally. The independent reviewer checked the route and session boundaries, found the payment state regression and flagged the draft-loss problem during conflict refresh. The fixes passed the final browser runs. Phase 7 can begin after developer review and successful hosted CI for the reviewed revision.

## Residual limitations

| Finding                                | Impact                                                                                                                                           | Follow-up                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Existing Prisma and tooling advisories | Six registry advisories remain, including one existing production dependency path.                                                               | Track compatible upstream fixes through the dependency review.                                      |
| Data-heavy operational screens         | Large employee and department views retain some localized state and legacy styles. The backend still owns pagination.                            | Measure with realistic volumes before changing the queries. Phase 10 covers capacity and profiling. |
| Accessibility scope                    | Chromium checked representative viewport sizes and keyboard interaction. Formal conformance and assistive-technology coverage remain unmeasured. | Expand accessibility verification with production acceptance.                                       |
| Live payment provider                  | The consultation preview, manual billing, reversal and synthetic financial flows were exercised in isolation.                                    | Use the separate provider-verification gate in Phase 8.                                             |
| Hosted CI                              | The combined changes are unstaged.                                                                                                               | Run hosted CI on the reviewed commit before entering Phase 7.                                       |

## Git and staging

Suggested combined Phase 6 and 6A groups, to stage separately during review:

```bash
git add -- apps/api/src/app.setup.ts apps/api/test/auth-email.integration.cjs
git add -- apps/web apps/api/scripts/verify-auth-browser.cjs apps/api/scripts/verify-clinical-browser.cjs .prettier-baseline.json package.json pnpm-lock.yaml
git add -- README.md docs/implementation/IMPLEMENTATION_ROADMAP.md docs/implementation/phase-06-frontend-architecture
```

Suggested messages:

- `fix(auth): exclude passive polling from session renewal`
- `feat(web): separate clinic routes and verify role-specific workflows`
- `docs(web): record Phase 6 architecture and verification`

## Combined working-tree inventory

Paths below are relative to the starting Git revision. Git may identify copies or moves after staging.

- `.prettier-baseline.json` (modified)
- `README.md` (modified)
- `apps/api/scripts/verify-auth-browser.cjs` (modified)
- `apps/api/src/app.setup.ts` (modified)
- `apps/api/test/auth-email.integration.cjs` (modified)
- `apps/web/eslint.config.mjs` (modified)
- `apps/web/package.json` (modified)
- `apps/web/src/app/account.tsx` (modified)
- `apps/web/src/app/employees.tsx` (removed)
- `apps/web/src/app/encounter-chart.tsx` (removed)
- `apps/web/src/app/inpatient.tsx` (removed)
- `apps/web/src/app/layout.tsx` (modified)
- `apps/web/src/app/operations.tsx` (removed)
- `apps/web/src/app/page.tsx` (removed)
- `apps/web/src/app/patient-flow-report.tsx` (removed)
- `apps/web/src/app/patient-inputs.tsx` (modified)
- `apps/web/src/app/patient-record.tsx` (removed)
- `apps/web/src/app/portal.tsx` (removed)
- `apps/web/src/app/reports.tsx` (removed)
- `apps/web/src/components/motion.tsx` (modified)
- `apps/web/src/components/record-picker.tsx` (modified)
- `apps/web/src/lib/api.ts` (modified)
- `docs/implementation/IMPLEMENTATION_ROADMAP.md` (modified)
- `package.json` (modified)
- `pnpm-lock.yaml` (modified)
- `apps/api/scripts/verify-clinical-browser.cjs` (new)
- `apps/web/components.json` (new)
- `apps/web/postcss.config.mjs` (new)
- `apps/web/src/app/(auth)/activate/page.tsx` (new)
- `apps/web/src/app/(auth)/forgot-password/page.tsx` (new)
- `apps/web/src/app/(auth)/layout.tsx` (new)
- `apps/web/src/app/(auth)/login/page.tsx` (new)
- `apps/web/src/app/(auth)/page.tsx` (new)
- `apps/web/src/app/(auth)/reset-password/page.tsx` (new)
- `apps/web/src/app/(auth)/verify-email/page.tsx` (new)
- `apps/web/src/app/(patient)/layout.tsx` (new)
- `apps/web/src/app/(patient)/portal/page.tsx` (new)
- `apps/web/src/app/(staff)/accounting/page.tsx` (new)
- `apps/web/src/app/(staff)/admissions/page.tsx` (new)
- `apps/web/src/app/(staff)/appointments/page.tsx` (new)
- `apps/web/src/app/(staff)/audit/page.tsx` (new)
- `apps/web/src/app/(staff)/billing/page.tsx` (new)
- `apps/web/src/app/(staff)/catering/page.tsx` (new)
- `apps/web/src/app/(staff)/clinical/page.tsx` (new)
- `apps/web/src/app/(staff)/dashboard/page.tsx` (new)
- `apps/web/src/app/(staff)/employees/page.tsx` (new)
- `apps/web/src/app/(staff)/inventory/page.tsx` (new)
- `apps/web/src/app/(staff)/laboratory/page.tsx` (new)
- `apps/web/src/app/(staff)/layout.tsx` (new)
- `apps/web/src/app/(staff)/patients/page.tsx` (new)
- `apps/web/src/app/(staff)/pharmacy/page.tsx` (new)
- `apps/web/src/app/(staff)/prescriptions/page.tsx` (new)
- `apps/web/src/app/(staff)/recovery/page.tsx` (new)
- `apps/web/src/app/(staff)/reports/page.tsx` (new)
- `apps/web/src/app/(staff)/triage/page.tsx` (new)
- `apps/web/src/app/(staff)/visits/page.tsx` (new)
- `apps/web/src/app/design.css` (new)
- `apps/web/src/components/applewood-logo.tsx` (new)
- `apps/web/src/components/query-provider.tsx` (new)
- `apps/web/src/components/ui/button.tsx` (new)
- `apps/web/src/features/admissions/inpatient.tsx` (new)
- `apps/web/src/features/auth/auth-screen.tsx` (new)
- `apps/web/src/features/auth/protected-layout.tsx` (new)
- `apps/web/src/features/auth/session-provider.tsx` (new)
- `apps/web/src/features/auth/sign-in-form.tsx` (new)
- `apps/web/src/features/consultation/registration-region.tsx` (new)
- `apps/web/src/features/consultation/registration.tsx` (new)
- `apps/web/src/features/dashboard/dashboard.tsx` (new)
- `apps/web/src/features/departments/department-page.tsx` (new)
- `apps/web/src/features/departments/filters.ts` (new)
- `apps/web/src/features/departments/operations.tsx` (new)
- `apps/web/src/features/employees/employees.tsx` (new)
- `apps/web/src/features/laboratory/result-form.tsx` (new)
- `apps/web/src/features/patients/encounter-chart.tsx` (new)
- `apps/web/src/features/patients/patient-desk.tsx` (new)
- `apps/web/src/features/patients/patient-record.tsx` (new)
- `apps/web/src/features/patients/use-desk-data.ts` (new)
- `apps/web/src/features/portal/portal.tsx` (new)
- `apps/web/src/features/reports/patient-flow-report.tsx` (new)
- `apps/web/src/features/reports/reports.tsx` (new)
- `apps/web/src/features/visits/use-visit-deletion.ts` (new)
- `apps/web/src/features/visits/visit-actions.tsx` (new)
- `apps/web/src/features/visits/visit-types.ts` (new)
- `apps/web/src/features/workspace/routes.ts` (new)
- `apps/web/src/features/workspace/staff-shell.tsx` (new)
- `apps/web/src/lib/utils.ts` (new)
- `apps/web/test/api.test.mjs` (new)
- `apps/web/test/filters-and-routes.test.mjs` (new)
- `docs/implementation/phase-06-frontend-architecture/01-baseline.md` (new)
- `docs/implementation/phase-06-frontend-architecture/02-frontend-architecture-audit.md` (new)
- `docs/implementation/phase-06-frontend-architecture/03-feature-and-route-inventory.md` (new)
- `docs/implementation/phase-06-frontend-architecture/04-target-frontend-architecture.md` (new)
- `docs/implementation/phase-06-frontend-architecture/05-design-system-and-ui-components.md` (new)
- `docs/implementation/phase-06-frontend-architecture/06-api-client-and-state-management.md` (new)
- `docs/implementation/phase-06-frontend-architecture/07-implementation-report.md` (new)
- `docs/implementation/phase-06-frontend-architecture/08-verification-report.md` (new)
- `docs/implementation/phase-06-frontend-architecture/09-before-and-after-architecture.md` (new)
- `docs/implementation/phase-06-frontend-architecture/10-migration-and-rollback.md` (new)
- `docs/implementation/phase-06-frontend-architecture/11-independent-frontend-review.md` (new)
- `docs/implementation/phase-06-frontend-architecture/12-final-architecture-closeout.md` (new)
- `docs/implementation/phase-06-frontend-architecture/PHASE_06_COMPLETION_REPORT.md` (new)
