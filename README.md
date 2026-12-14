# Clinic Management System

A local full-stack clinic workspace built with Next.js, NestJS, PostgreSQL and Prisma. The original architecture illustration is available in `index.html`.

## Implemented modules

| Module                  | Available workflows                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Patient desk            | Register/search patients, open outpatient/inpatient visits, update visit status and inspect workflow history                        |
| Triage                  | Record temperature, blood pressure, pulse, weight, oxygen saturation and assessment notes                                           |
| Clinical records        | Append visit assessments, diagnoses and treatment plans                                                                             |
| Inpatient               | Manage beds and admissions, assign clinicians, transfer patients and discharge them with follow-up notes                            |
| Laboratory              | Request tests and record final results; finalized results cannot be overwritten                                                     |
| Pharmacy                | Prescribe a medicine batch and dispense once, with automatic stock deduction and usage history                                      |
| Inventory / procurement | Receive batches, record stock adjustments, track expiry dates and reorder levels                                                    |
| Billing                 | Create visit charges and record partial/full payments in KES, with unique receipt references                                        |
| Recovery                | Record nursing observations and recovery care                                                                                       |
| Catering                | Record meal orders, diets and restrictions                                                                                          |
| Appointments            | Book a future appointment and mark it attended or cancelled                                                                         |
| Patient portal          | Clinic-provisioned patient login with access to their own visits, finalized results, prescriptions, appointments and balances       |
| Accounting              | Record categorized expenses with unique references and view collections less expenses                                               |
| Administration          | Create role-assigned staff accounts, deactivate accounts and inspect audit entries                                                  |
| Reports                 | Patient/visit counts, recorded collections by method, outstanding balances, pending tests, appointments and low-stock/expiry alerts |

Administrators and receptionists can open **View record** and select **Edit patient** to update patient details. Administrators can select **Delete patient** and confirm with the patient number. Patients linked to visits, appointments or a portal login are archived to preserve their history. Archiving disables portal access, edits, and new visits or appointments. The system permanently deletes unlinked patients and audits both actions.

Departments are under **Departments & administration** after signing in. The API enforces role-based authorization for both reads and writes. Menu configuration controls navigation visibility and does not independently grant backend permissions. Clinical notes are append-only. Successful changes create audit entries in the same transaction. Billing and stock mutations use serializable transactions; conflicts return an instruction to refresh and retry. Money is stored as integer cents.

Administrators can use **Audit** to find attributable clinical access and business events, review patient privacy requests, and generate a bounded JSON copy for a selected patient. Consult the clinic's approved release procedure before delivery. Engineering verification and draft organizational procedures are in the [Phase 9 reports](docs/implementation/phase-09-audit-privacy-compliance/PHASE_09_COMPLETION_REPORT.md).

## Role access

Role permissions are defined once in `packages/access` and used by both the API and workspace. The table summarizes default role permissions. Menu customization does not independently grant API access.

| Role                                       | Access                                                                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Super administrator / clinic administrator | All departments, patient registration, visits and staff administration                                                              |
| Receptionist                               | Register patients, open visits, search, view and edit patient records. No patient deletion, department tabs or visit status changes |
| Clinician 1, 2 or 3                        | Clinical records, Triage, Laboratory, Pharmacy stock, Stock usage history, Recovery and Inpatient                                   |

Clinicians can add clinical notes and request laboratory tests. Triage, recovery, pharmacy stock and stock usage history are read-only for standalone clinician roles. Triage and recovery writes and amendments require an independently assigned role with the relevant permission. Prescribing is available within **Clinical records**, with dispensing reserved for pharmacy staff. Other specialist roles retain their department access.

In **Employees**, open an employee's details and select **Edit roles** to change their assigned roles. Use **Edit menu** to customize the employee's visible menus. Menu customization controls navigation visibility. Access to department records, reports and inpatient data remains subject to backend authorization. Employee administration requires an administrator role. The API applies role changes on the next request, including for existing sessions. Menu changes affect navigation. Refresh or sign in again to update navigation. Only a super administrator can assign or manage clinic administrator roles. Administrators cannot change their own role, change a super administrator's role, or convert a patient account into staff.

## Add employees and assign passwords

Administrators can click **Employees** in the top workspace navigation, or **Departments & administration → Employees & accounts**.

Enter the employee's name and email, select their **User Role**, and choose **Create employee login** to send a 24-hour activation link. An administrator can explicitly choose assisted setup when email access is unreliable. Share the temporary credential through a trusted channel. It expires after 30 minutes and can establish one password setup session. Assigned roles determine backend access. The **Access** menu controls navigation visibility.

The employee directory supports name/email search and role/status filters. Use **Edit details** to update names and login email, **Reset password** to assign new credentials, and **Reactivate** to restore an inactive account. Password resets and deactivation invalidate previous sessions; reactivation does not restore old sessions. **Delete account** requires typing the account email. The system permanently deletes unused accounts and deactivates accounts linked to clinic activity to preserve their history. Own accounts and protected administrator accounts cannot be changed through these employee actions. The **Patient portal account** option lets administrators provision a patient login linked to a recent patient record.

Use **Edit access** in the directory header to rename or hide workspace menus and add named shortcuts to destination sections. Changes apply when staff sign in or refresh. Staff see shortcuts to sections that contain a menu they can access. The Employees menu remains available to administrators who can manage access.

## Staff dashboard

Staff land on **Dashboard** after signing in. **Work activity** shows counters for their visible work areas, including queues, daily activity, and stock alerts where applicable. Select a counter to open its work area. The panel refreshes every minute and has a **Refresh** button. Daily counters use Africa/Nairobi time. The patient portal shows a personal activity summary from the patient’s own record.

Signed-in administrators receive an in-app notification when reception registers a patient. Each alert shows the patient’s name, patient number and registration time.

## Management reports

Administrators and accountants have report access according to their assigned permissions. Displaying the **Reports** menu does not independently grant access to the reports API. Open **Reports** from the workspace navigation or **Departments & administration → Reports**.

Select **From date** / **To date**, use **Today**, **This month**, or **All dates / reset**, then **Apply filters**. Dates include the entire selected day in Africa/Nairobi time. Visit status filters visits and distinct patients served, care department filters care entries, and collection method filters recorded collections. Other period totals retain their own date basis (registration, charge/payment creation, expense incurred date, prescription dispensing, or appointment schedule). Outstanding balances cover all dates and payment methods; stock alerts show current inventory. Download the displayed aggregates with **Download CSV**.

The API accepts `GET /operations/reports?from=YYYY-MM-DD&to=YYYY-MM-DD&status=COMPLETED&department=CLINICAL&method=CASH`. Every filter is optional. Invalid dates, reversed ranges and unknown filter values return a validation error.

## Workspace architecture

| Workspace                          | Ownership                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `@cms/web` in `apps/web`           | Next.js routes, UI, frontend validation and API client                     |
| `@cms/api` in `apps/api`           | NestJS, authoritative authorization, business rules, Prisma and PostgreSQL |
| `@cms/access` in `packages/access` | Access definitions shared by the web and API                               |

The staff layout supports direct URLs such as `/dashboard`, `/patients`, `/laboratory` and `/appointments`. Patients sign in to their own layout at `/portal`. Sign-in and recovery also have dedicated routes at `/login`, `/forgot-password` and `/reset-password`. Existing email invitation, verification and password-reset links still open at the root URL. The NestJS API authorizes access to records.

Each application depends on the shared access package. The web application reaches clinic data over the API. Future Redis, BullMQ and workers belong in the backend workspace.

The NestJS API keeps existing `/api/v1/operations` routes. The controller delegates to care and laboratory, medication and inventory, billing, appointments, employees, patient portal and reporting providers. Workflows and those domains share audited transaction infrastructure where their operations already require an atomic audit write. See the [backend architecture design](docs/implementation/phase-05-backend-architecture/05-target-architecture-design.md).

## Requirements

- Node.js 24.19.0 is the reproducible pin in `.node-version`. The workspace accepts Node.js `>=24.19.0 <25` and requires pnpm 11.23.0.
- PostgreSQL 16 or Docker with the Compose plugin. Local backup and restore drills use PostgreSQL client tools.
- Run `corepack enable` and `corepack install` from the root when using Corepack. Confirm `pnpm -v` prints `11.23.0`. The first install after pnpm 10 may prompt to recreate generated node_modules for the v11 store. Keep build approvals in `pnpm-workspace.yaml`. Use `pnpm.cmd` on Windows if PowerShell blocks `pnpm.ps1`.

## Local setup

1. Copy `.env.example` to `.env`. On Linux use `cp .env.example .env`. In PowerShell use `Copy-Item .env.example .env`. Set `DATABASE_URL`, a random `JWT_SECRET` of at least 32 bytes, and a unique bootstrap administrator passphrase of at least 15 characters and a separate `CMS_MFA_KEY` generated with `openssl rand -hex 32`. Keep these values in your local `.env`.
2. For Compose PostgreSQL, set a URL-safe `POSTGRES_PASSWORD` in `.env` and use the same password in `DATABASE_URL`. Compose also requires a URL-safe `REDIS_PASSWORD` and a dedicated 64-hex-character `CMS_AUTH_EMAIL_OUTBOX_KEY` when resolving the service configuration. Run `docker compose -f compose.yaml -f compose.host.yaml up -d db` and wait for PostgreSQL to become healthy.
3. From the repository root, run the following. Use the migration and seed commands only against an approved local synthetic database.

   ```sh
   pnpm install --frozen-lockfile
   pnpm db:generate
   pnpm db:validate
   pnpm db:deploy
   pnpm db:seed
   pnpm dev
   ```

4. Open the [clinic workspace](http://localhost:3000) and check [API readiness](http://localhost:3001/api/v1/health/ready). Sign in with the configured bootstrap administrator. Seeding creates a missing administrator and preserves existing passwords.

Run `pnpm --filter @cms/web dev` or `pnpm --filter @cms/api dev` to start one application. Run `pnpm exec turbo run build --filter=@cms/web` or `pnpm exec turbo run build --filter=@cms/api` for individual builds.

The API and Compose read backend settings from the root environment. Keep database, JWT, administrator, SMTP and M-Pesa credentials server-side. For direct Next.js development, set `NEXT_PUBLIC_API_URL` in your shell or in `apps/web/.env.local` using the web template. The default is `http://localhost:3001`. Rebuild after changing this browser-visible variable for a production build. Leave provider credentials empty for normal synthetic development.

## Containers

The production topology uses the standalone `compose.prod.yaml` with explicit release images, Nginx HTTPS ingress, private PostgreSQL and Redis networks, and protected per-service configuration. Begin with `.env.production.example`, then follow the [deployment and rollback runbook](docs/implementation/phase-11-production-infrastructure/20-deployment-and-rollback-runbook.md) for database provisioning, the one-shot migration, optional first administrator bootstrap, and certificate setup.

Phase 12 adds CI, release image and deployment tooling. The Phase 12A follow-up tightened release gating, SemVer validation, migration quiescence and rollback compatibility. The phase remains partially complete pending isolated candidate-image Compose verification, regression suites, image scanning, actionlint/upstream pin checks and hosted workflow evidence. See the [Phase 12 completion report](docs/implementation/phase-12-cicd-and-release-management/PHASE_12_COMPLETION_REPORT.md) and [Phase 12A closeout](docs/implementation/phase-12-cicd-and-release-management/28-final-remediation-and-closeout.md). No images were published or deployed.

With a local synthetic environment configured, set a URL-safe `REDIS_PASSWORD`, a stable `CMS_REDIS_NAMESPACE`, and a dedicated `CMS_AUTH_EMAIL_OUTBOX_KEY` generated with `openssl rand -hex 32`. Run `docker compose -f compose.yaml -f compose.mail.yaml up --build -d`. Compose applies PostgreSQL migrations and seeds the administrator before starting the API and worker. PostgreSQL and Redis use persistent volumes. The API, web and Mailpit development ports bind to loopback. Compose embeds `NEXT_PUBLIC_API_URL` at build time. The production session cookie requires HTTPS. This Compose stack is for local development and verification.

The worker runs from the API image with `node dist/worker.js`. For a compiled host run, set `CMS_BACKGROUND_JOBS=true`, configure `CMS_REDIS_URL` and use `pnpm --filter @cms/api start:worker`. Share the Redis namespace and dedicated email encryption key with the API. Inspect database readiness with `/api/v1/health/ready` and queue counts with `docker compose exec worker node dist/jobs/status.js`. See the [Phase 10 operations and verification reports](docs/implementation/phase-10-performance-and-background-jobs/PHASE_10_COMPLETION_REPORT.md) for isolation, failure behavior and migration procedures.

## API

Select **Forgot password?** to request recovery, verification or an invitation resend. Recovery and verification links expire after 30 minutes. Open the link and complete the form in the clinic workspace. Password reset revokes existing sessions. Existing users can sign in with their permanent password and verify their address before using self-service recovery. Administrators must reissue any outstanding six-digit setup credentials after migration. Administrators enroll an authenticator on first sign-in and should store their one-time recovery codes securely.

For host development, run `docker compose -f compose.yaml -f compose.mail.yaml up -d mailpit`. Set `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, `SMTP_LOCAL_CAPTURE=true`, `SMTP_FROM=no-reply@clinic.test` and `APP_PUBLIC_URL=http://localhost:3000`. Keep SMTP credentials and payment provider credentials empty. Use the [local Mailpit inbox](http://127.0.0.1:8025) to open messages for synthetic accounts. Inside Compose the API and worker use `mailpit:1025`. Production requires an HTTPS application URL, dedicated MFA key and real SMTP configuration. Omit the local overlay in production.

Active browser API requests renew a 30-minute idle window, with a maximum of eight hours per sign-in. Set `CMS_SESSION_IDLE_MINUTES` to a value from 5 to 120 for the local workstation policy. Logout ends all sessions for that account.

Browser mutations send the configured frontend origin. For direct authentication API calls, send `Origin` matching `CMS_WEB_ORIGIN` (including scheme and port).

All routes below are relative to `/api/v1`; authenticated requests use the session cookie.

- Authentication: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password`
- Health: `GET /health/live`, `GET /health/ready`
- Patients: `GET /patients?search=&page=&pageSize=`, `GET /patients/:id`, `POST /patients`, `PATCH /patients/:id`, `DELETE /patients/:id`
- Visits: `GET /visits?status=`, `POST /visits`, `POST /visits/:id/status`, `GET /visits/:id/history`
- Department lists: `GET /operations/:area`, where area is `care`, `labs`, `stock`, `prescriptions`, `invoices`, `movements`, `appointments`, `expenses`, `staff` or `audit`
- Care: `POST /operations/care` with `visitId`, `department`, `summary`, `details`. Departments: `TRIAGE`, `CLINICAL`, `RECOVERY`, `CATERING`
- Laboratory: `POST /operations/labs`, `POST /operations/labs/:id/result`
- Stock: `POST /operations/stock`, `POST /operations/stock/:id/movements`
- Pharmacy: `POST /operations/prescriptions`, `POST /operations/prescriptions/:id/dispense`
- Billing: `POST /operations/invoices`, `POST /operations/invoices/:id/payments`
- Appointments: `POST /operations/appointments`, `POST /operations/appointments/:id/status`
- Employee editing: `PATCH /operations/staff/:id`, `DELETE /operations/staff/:id`, `POST /operations/staff/:id/password`, `POST /operations/staff/:id/reactivate`
- Staff: `POST /operations/staff`, `POST /operations/staff/:id/deactivate`, `POST /operations/staff/:id/role`
- Accounting: `POST /operations/expenses`
- Patient portal: `GET /operations/portal` (patient role; ownership is resolved from the session)
- Reports: `GET /operations/reports`
- Inpatient: `/workflows/beds`, `/workflows/clinicians`, `/workflows/admissions`, with transfer/discharge under `/workflows/admissions/:id`
- Encounter charts and amendments: `/workflows/chart/:visitId`, `/workflows/care/:id/amendments`, `/workflows/labs/:id/amendments`
- Payment reversal: `POST /workflows/payments/:id/reverse`

Visit, patient and stock selectors query the database with pagination. Department lists return 50 records by default and up to 100 per page. Financial reports preserve period accounting and all-time outstanding balances. An oversized patient-flow report asks staff to shorten the date window. Payments accept `CASH`, `MPESA_RECORDED` or `BANK_RECORDED` and integer `amountCents`.

## Validation

| Command             | Purpose                                                              |
| ------------------- | -------------------------------------------------------------------- |
| `pnpm lint`         | Application ESLint checks                                            |
| `pnpm format`       | Apply the repository formatting policy                               |
| `pnpm format:check` | Check repository formatting                                          |
| `pnpm typecheck`    | Check application TypeScript                                         |
| `pnpm test`         | Run safe unit, service and access parity tests                       |
| `pnpm build`        | Produce both application builds                                      |
| `pnpm check`        | Run the safe workspace validation gate                               |
| `pnpm db:generate`  | Generate the API Prisma client                                       |
| `pnpm db:validate`  | Validate the Prisma schema                                           |
| `pnpm db:migrate`   | Create or apply development migrations on an approved local database |
| `pnpm db:deploy`    | Apply existing migrations to the configured approved database        |
| `pnpm db:seed`      | Run the existing seed against the configured approved database       |

Turbo uses a local build cache. API tasks generate the Prisma client before compilation or tests that need it. Database changes and external-state tests run outside the cache. Use `pnpm exec turbo run build --filter=@cms/api` or `pnpm exec turbo run typecheck --filter=@cms/api` for filtered API checks. For direct `pnpm --filter @cms/api build` or `pnpm --filter @cms/api typecheck` in a clean checkout, run `pnpm db:generate` first.

For PostgreSQL integration tests, use an approved disposable `DATABASE_URL` whose database name ends in `_test`. Apply migrations against that database and explicitly opt in with `CMS_TEST_DATABASE=true`:

```sh
export CMS_TEST_DATABASE=true
pnpm db:deploy
pnpm test:integration
pnpm test:integration:full
```

In PowerShell use `$env:CMS_TEST_DATABASE = 'true'` before the pnpm commands. The full suite covers HTTP authorization, amendments, payment reversals and concurrent bed assignment. CI runs integration and access verification in separate jobs with separate disposable PostgreSQL databases.

With a local API connected to the same approved disposable `_test` database and `CMS_TEST_DATABASE=true`, `pnpm verify:access` creates and removes temporary records while checking administrator, receptionist and clinician access and existing sessions after role changes.

For Phase 13 operations, use `infrastructure/backup/backup.sh` with the dedicated `cms_backup` identity, OpenPGP recipient and a protected rclone storage configuration. The optional Compose overlays add monitoring and loopback database access for the host backup service. Installation and activation require operator approval. Run the synthetic PostgreSQL 16 and MinIO recovery drill with `bash infrastructure/verification/start-recovery-fixtures.sh` after installing PostgreSQL 16 clients, rclone and GnuPG and generating Prisma Client. See the [operations and recovery report](docs/implementation/phase-13-monitoring-backups-and-reliability/PHASE_13_COMPLETION_REPORT.md) and [backup setup](docs/implementation/phase-13-monitoring-backups-and-reliability/11-postgresql-backup-automation.md).

For private monitoring, combine `compose.prod.yaml` with `compose.monitoring.yaml`, provision the protected metrics token and Grafana password, and keep the management ports bound to loopback. Configure SSH tunneling or an approved private management path. The synthetic rehearsal verifies the dashboard and restricted PostgreSQL and Redis collectors. Production alert routing and collector credentials require operator setup. [Monitoring setup and verification](docs/implementation/phase-13-monitoring-backups-and-reliability/08-infrastructure-monitoring-and-dashboards.md)

## M-Pesa sandbox

Consultation STK Push uses Safaricom’s Daraja sandbox. Configure the `MPESA_*` settings in `.env`, including the clinic-approved whole-KES `MPESA_CONSULTATION_FEE_KES`. Run the API in an environment that can make outbound HTTPS requests to `sandbox.safaricom.co.ke`. Use the consumer key and secret from the same Daraja sandbox app, and configure a public HTTPS callback base ending in `/api/v1/mpesa/callback`. Restart the API after editing `.env`. If the API cannot reach the sandbox or obtain an OAuth token, it stops before sending any STK Push.

## Integration and release limits

Billing supports manual M-Pesa and bank receipt records. The consultation STK Push integration uses Daraja sandbox only. Patient accounts must be provisioned by a clinic administrator; public signup is disabled. Automatic bank reconciliation, clinician scheduling/capacity allocation and external clinical terminology integration are not implemented. Care entries do not implement prescribing decision support or diagnostic interpretation. Production backup/monitoring activation, privacy/compliance review and clinical acceptance testing must be completed for an actual deployment. This implementation has not been approved for live medical use.

At registration, review possible name matches before continuing to consultation payment. Use another identifier when available. The warning is advisory. Use **Inpatient Care** to admit a visit and assign a bed.

Phase 2 separates clinical chart access from administrative patient and visit access. Reception can still record patient-reported safety information during registration. Changing existing allergies or medical alerts requires both chart and patient-update permissions. Clinical and privacy acceptance, hosted validation and the remaining release gates apply before live use.

Accountants and administrators can review unresolved consultation attempts under **Reports → M-Pesa reconciliation**. Recorded collections use posting date in Africa/Nairobi. Internal payment corrections appear by correction date and reopen the affected invoice balance. Any return of money is handled separately.

Reception can choose **Register without payment** to open an unpaid consultation for ordinary billing. Accountants and administrators can record evidence against an official provider source, review unmatched transactions and explicitly associate a verified consultation with an existing patient. The [Phase 8A reconciliation procedure](docs/implementation/phase-08-financial-integrity/15-final-reconciliation-and-closeout.md) describes verification and exceptions.

## Phase 14 verification

Phase 14 records exact-revision CI failures, targeted dependency remediation, synthetic regression and measured performance limits. The current verdict permits staging preparation. See the [Phase 14 completion report](docs/implementation/phase-14-comprehensive-verification/PHASE_14_COMPLETION_REPORT.md) and [verification register](docs/implementation/phase-14-comprehensive-verification/27-final-verification-register.md).
