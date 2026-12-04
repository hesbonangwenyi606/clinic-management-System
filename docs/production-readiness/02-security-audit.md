# Security and authorization audit

Source review of authentication, role enforcement, endpoint projections, portal ownership, frontend handling and tenant boundaries. No live requests, exploits or synthetic patient writes were performed. Static verification covers source behavior, while deployed configuration and HTTP enforcement remain unverified.

## Threat model

| Boundary | Threat | Existing control | Release evidence |
|---|---|---|---|
| Browser to proxy and API | Session disclosure, cross-origin mutations, shared workstations | Strict HttpOnly cookie, conditional Secure, origin allowlist, no-store, short JWT | HTTPS and cookie capture, origin and cache header checks, account-switch browser tests |
| Authenticated staff to clinical and financial records | Excessive fields, object access outside duty, inappropriate role combination | Global JWT and roles guards, operation-level checks, selected response fields | Clinically approved field and object matrix, with automated synthetic principal coverage |
| Patient to portal | Access to another patient, archived or mislinked account | Patient mapping from authenticated account and active patient check | Two independent synthetic portal accounts and archived-account denial |
| Administrators to access management | Privilege escalation, credential misuse | Self-change restrictions, primary administrator hierarchy, frontend menus constrained by roles | Distinct administrator levels, MFA and independent role-assignment approval policy |
| API to PostgreSQL and audit | Cross-clinic disclosure, suppressed access trail | UUID keys, relational links, selected audit writes | Dedicated single-clinic database or verified tenant isolation, protected audit storage and read-event coverage |
| Payment provider and SMTP to application | Forged callbacks, account identification, notification disclosure | Dedicated callback handler, recovery throttles and TLS SMTP | Financial provider verification and SMTP privacy controls before enablement |

The findings map to OWASP access control and authentication, cryptographic and security configuration, and logging objectives. Findings below identify demonstrated repository gaps rather than a formal ASVS certification.

## Findings

| ID | Agent and subsystem | Severity | Evidence and current behavior | Impact | Remediation and acceptance | Effort and dependencies | Status |
|---|---|---|---|---|---|---|---|
| SEC-01 | 4, clinical response authorization | P0 | `packages/access/index.js:18–31` grants reception patient read and visit history. `apps/api/src/workflows/workflows.module.ts:26` uses patients.read. `apps/api/src/workflows/workflows.service.ts:65–74,101–106` exposes allergies, medical alerts and full admission scalars/events unconditionally, including discharge summaries and event details. `apps/api/src/visits/visits.service.ts:68–71` returns full workflow notes, including notes populated from discharge summaries. `apps/api/src/patients/patients.service.ts:104–124` returns full patient scalar fields and visit reasons. Payment totals separately require invoices.read at `apps/api/src/patients/patients.controller.ts:39–42`. | Reception and other broad reader roles are permitted to receive clinical fields beyond demonstrated duties. | Define separate registration, queue and chart projections with independent clinical permissions. Strip shared history notes and gate archived records. Approved role tests prove field absence for non-clinical roles and required access for clinical roles. | 1–3 engineer-days. Requires clinic field-level access approval and database fixture tests. | VERIFIED_DEFECTIVE |
| SEC-02 | 14, tenant boundaries | P0 for a shared deployment | `apps/api/prisma/schema.prisma:52–425` has no clinic, branch or tenant entity or scope key, including singleton workspace menu defaults. `apps/api/src/patients/patients.service.ts:49–84` and `apps/api/src/operations/operations.service.ts:49–80,417–423` query globally. | Shared hosting would expose records across independent clinics. | Release one organization per isolated deployment and database. For shared rollout require membership-bound predicates, matching foreign keys, scoped uniqueness, audit/report/job segregation, and positive and negative two-tenant regression coverage. | 0.5–1 day for isolated provisioning and evidence, multi-week for shared conversion. Requires tenancy decision. | VERIFIED_MISSING |
| SEC-03 | 4, password and provisioning | P1 | `apps/api/src/auth/password-policy.ts:3–10` permits six characters with case rules. `apps/api/src/auth/temporary-password.ts:4–13` uses cryptographic randomness, six digits, five failures and 48-hour validity. `apps/api/src/operations/operations.service.ts:191–206,336–346` accepts administrator-chosen permanent credentials and returns generated temporary credentials to the caller. `apps/api/src/auth/auth.service.ts:122–145` uses bcrypt cost 12 and increments the session version on change. | Weak user choices and administrator knowledge of credentials increase account takeover risk. | Enforce long passwords, block common/compromised choices, use short-lived single-use high-entropy enrollment and require the user to set their own credential. Verify expired/consumed enrollment and successful session rotation. | 2–4 days. Requires approved delivery channel, compatibility plan and UI changes. | VERIFIED_DEFECTIVE |
| SEC-04 | 4, privileged credentials | P1 | `apps/api/src/auth/auth.controller.ts:28–34,49–62` and `apps/api/src/auth/auth.service.ts:26–59,61–106` implement single-factor login and email reset. No distinct second-factor or privileged reset path appears in the auth routes or user model at `apps/api/prisma/schema.prisma:64–102`. | A privileged password or mailbox compromise can result in broad administrative access. | Require phishing-resistant MFA for privileged accounts, protected recovery and step-up for access changes. Assert administrator login and reset preserve MFA policy. | 3–7 days. Requires identity/enrollment and emergency access policy. | VERIFIED_MISSING |
| SEC-05 | 4, CSRF and throttling | P1 | `apps/api/src/app.setup.ts:6–23` accepts absent Origin on unsafe methods. `apps/api/src/auth/auth.controller.ts:14–20,28–59` uses SameSite Strict and per-IP auth throttles. `apps/api/src/app.module.ts:17–30` configures throttling without shared storage. | Request provenance and abuse controls depend on proxy configuration and instance count. Clinic NATs can share limits, while attempts can span client addresses. | Enforce a documented origin/CSRF policy on cookie mutations with separate server-to-server routes, verify trusted proxy headers, and layer account/edge limits. Verify intended and unintended origins and shared NAT fairness. | 1–2 days. Requires proxy topology and synthetic gateway tests. | VERIFIED_PARTIAL |
| SEC-06 | 4, password recovery privacy | P1 | `apps/api/src/auth/auth.service.ts:26–59` gives generic responses, ten-minute OTP, five attempts, HMAC storage, a per-user resend interval and transactional revocation. Requests for eligible users await SMTP synchronously, while ineligible accounts return early. The same JWT secret signs sessions and keys recovery hashes. | Timing may distinguish accounts. Synchronous delivery adds recovery latency and availability dependency. | Return uniformly through a durable delivery path, cap abuse per account and address, separate key purpose and redact delivery telemetry. Verify indistinguishable public behavior in synthetic tests. | 1–3 days. Requires a verified local mail sink and delivery design. | VERIFIED_PARTIAL |
| SEC-07 | 4, audit integrity | P1 | `apps/api/prisma/schema.prisma:334–345` stores a regular AuditLog relation. `apps/api/src/operations/operations.service.ts:27–33,49–80,394–415` writes transactional mutation logs, while list and portal paths return directly. Patient and chart detail writes exist at `apps/api/src/patients/patients.service.ts:123` and `apps/api/src/workflows/workflows.service.ts:101–106`. | Sensitive read history is incomplete. Deployed audit write/delete permissions and immutable export are unverified. | Define read and mutation events with actor, time, object and outcome, least-privilege write-only application path and protected export. Prove required access events and denied modification with production-like credentials. | 2–4 days. Requires data governance, database roles and operations. | VERIFIED_PARTIAL |
| SEC-08 | 2, browser privacy and content policy | P2 | `apps/web/src/lib/api.ts:17–24` and `apps/api/src/app.setup.ts:14–18` use no-store. `apps/web/src/app/page.tsx:126–127,213–219,271–272` persists opt-in sign-in email and invalidates main fetches on expiry. `apps/web/next.config.ts:5–12` has frame/base/object restrictions with no script-source directive. Theme preference is stored at `apps/web/src/components/theme-toggle.tsx:12–22`. | Shared devices retain sign-in email by choice and in-memory workflow cleanup needs browser verification. Script injection defense in depth is limited. | Disable remembered identity by default on shared clinic devices, validate state cleanup and back navigation between accounts, and deploy a tested script CSP and HTTPS edge headers. | 1–3 days. Requires proxy and browser verification. | VERIFIED_PARTIAL |

## Endpoint authorization matrix

All paths are relative to `/api/v1`. Policies are checked by the global guards in `apps/api/src/app.module.ts:27–30`. Every listed permission in `packages/access/index.js:20–63` includes both administrator roles unless explicitly stated otherwise. Primary and additional assigned roles are combined. Operations routes use service-level checks after authentication. The evidence is static.

| Method and path | Effective access | Controller evidence |
|---|---|---|
| POST `/auth/login` | Public, throttled | `apps/api/src/auth/auth.controller.ts:30` |
| POST `/auth/logout` | Public, verifies cookie for revocation | `apps/api/src/auth/auth.controller.ts:38` |
| POST `/auth/password-recovery` | Public, throttled | `apps/api/src/auth/auth.controller.ts:51` |
| POST `/auth/password-recovery/reset` | Public, throttled | `apps/api/src/auth/auth.controller.ts:59` |
| POST `/auth/password` | Authenticated self, temporary allowed | `apps/api/src/auth/auth.controller.ts:66` |
| PATCH `/auth/profile` | Authenticated self | `apps/api/src/auth/auth.controller.ts:73` |
| GET `/auth/me` | Authenticated self, temporary allowed | `apps/api/src/auth/auth.controller.ts:79` |
| GET `/patients` | patients.read | `apps/api/src/patients/patients.controller.ts:15` |
| GET `/patients/summary` | patients.read | `apps/api/src/patients/patients.controller.ts:25` |
| GET `/patients/reception-alerts` | Admins | `apps/api/src/patients/patients.controller.ts:31` |
| GET `/patients/:id` | patients.read, payment fields separately gated | `apps/api/src/patients/patients.controller.ts:39` |
| POST `/patients` | patients.create | `apps/api/src/patients/patients.controller.ts:45` |
| PATCH `/patients/:id` | patients.update | `apps/api/src/patients/patients.controller.ts:50` |
| DELETE `/patients/:id` | patients.delete | `apps/api/src/patients/patients.controller.ts:56` |
| GET `/visits` | visits.read | `apps/api/src/visits/visits.controller.ts:17` |
| GET `/visits/summary` | visits.read | `apps/api/src/visits/visits.controller.ts:22` |
| POST `/visits` | visits.create | `apps/api/src/visits/visits.controller.ts:26` |
| GET `/visits/:id/history` | visits.history | `apps/api/src/visits/visits.controller.ts:32` |
| DELETE `/visits/:id` | visits.delete | `apps/api/src/visits/visits.controller.ts:36` |
| PATCH `/visits/:id` | visits.update | `apps/api/src/visits/visits.controller.ts:40` |
| POST `/visits/:id/status` | visits.status and transition checks | `apps/api/src/visits/visits.controller.ts:44` |
| GET `/health/live` | Public liveness | `apps/api/src/health.controller.ts:8` |
| GET `/health/ready` | Public readiness | `apps/api/src/health.controller.ts:9` |
| POST `/mpesa/consultation` | patients.create | `apps/api/src/mpesa/mpesa.module.ts:190` |
| GET `/mpesa/consultation/:id` | patients.create | `apps/api/src/mpesa/mpesa.module.ts:191` |
| POST `/mpesa/callback/:token` | Public JWT bypass, provider token checked in service | `apps/api/src/mpesa/mpesa.module.ts:192` |
| GET `/workflows/beds` | Admins, clinicians, recovery nurse | `apps/api/src/workflows/workflows.module.ts:16` |
| POST `/workflows/beds` | Admins | `apps/api/src/workflows/workflows.module.ts:17` |
| GET `/workflows/clinicians` | Admins, clinicians, recovery nurse | `apps/api/src/workflows/workflows.module.ts:18` |
| GET `/workflows/admissions` | Admins, clinicians, recovery nurse | `apps/api/src/workflows/workflows.module.ts:19` |
| POST `/workflows/admissions` | Admins and clinicians | `apps/api/src/workflows/workflows.module.ts:20` |
| POST `/workflows/admissions/:id/transfer` | Admins, clinicians, recovery nurse | `apps/api/src/workflows/workflows.module.ts:21` |
| POST `/workflows/admissions/:id/discharge` | Admins and clinicians | `apps/api/src/workflows/workflows.module.ts:22` |
| POST `/workflows/care/:id/amendments` | care.read, department write permission and original author or admins | `apps/api/src/workflows/workflows.module.ts:23` |
| POST `/workflows/labs/:id/amendments` | labs.result and final result | `apps/api/src/workflows/workflows.module.ts:24` |
| POST `/workflows/payments/:id/reverse` | Admins and accountant | `apps/api/src/workflows/workflows.module.ts:25` |
| GET `/workflows/chart/:id` | patients.read, limited section checks | `apps/api/src/workflows/workflows.module.ts:26` |
| GET `/operations/portal` | Patient, own linked record | `apps/api/src/operations/operations.module.ts:12` |
| POST `/operations/expenses` | expenses.read (same role set as expenses.create) | `apps/api/src/operations/operations.module.ts:13` |
| GET `/operations/reports` | reports.read | `apps/api/src/operations/operations.module.ts:14` |
| GET `/operations/dashboard` | Staff, metrics restricted by role and modules | `apps/api/src/operations/operations.module.ts:15` |
| GET `/operations/patient-flow` | reports.read | `apps/api/src/operations/operations.module.ts:16` |
| GET `/operations/role-access/:role` | Admins, super administrator for clinic admin target | `apps/api/src/operations/operations.module.ts:17` |
| GET `/operations/access/menus` | Admins | `apps/api/src/operations/operations.module.ts:18` |
| PATCH `/operations/access/menus` | Admins | `apps/api/src/operations/operations.module.ts:19` |
| PATCH `/operations/role-access/:role` | Admins, super administrator for clinic admin target | `apps/api/src/operations/operations.module.ts:20` |
| GET `/operations/:area` | :area.read using supported area policy and care department filter | `apps/api/src/operations/operations.module.ts:21` |
| POST `/operations/care` | care.department | `apps/api/src/operations/operations.module.ts:22` |
| POST `/operations/labs` | labs.create | `apps/api/src/operations/operations.module.ts:23` |
| POST `/operations/labs/:id/result` | labs.result | `apps/api/src/operations/operations.module.ts:24` |
| POST `/operations/stock` | stock.create | `apps/api/src/operations/operations.module.ts:25` |
| POST `/operations/stock/:id/movements` | stock.create (same role set as stock.adjust) | `apps/api/src/operations/operations.module.ts:26` |
| POST `/operations/prescriptions` | prescriptions.create | `apps/api/src/operations/operations.module.ts:27` |
| POST `/operations/prescriptions/:id/dispense` | prescriptions.dispense | `apps/api/src/operations/operations.module.ts:28` |
| POST `/operations/invoices` | invoices.create | `apps/api/src/operations/operations.module.ts:29` |
| POST `/operations/invoices/:id/payments` | invoices.payment | `apps/api/src/operations/operations.module.ts:30` |
| POST `/operations/appointments` | appointments.create | `apps/api/src/operations/operations.module.ts:31` |
| POST `/operations/appointments/:id/status` | appointments.create (same role set as appointments.update) | `apps/api/src/operations/operations.module.ts:32` |
| POST `/operations/staff` | Admins, constrained target roles | `apps/api/src/operations/operations.module.ts:34` |
| PATCH `/operations/staff/:id` | Admins, constrained targets | `apps/api/src/operations/operations.module.ts:35` |
| DELETE `/operations/staff/:id` | Admins, no self-delete or protected target | `apps/api/src/operations/operations.module.ts:36` |
| POST `/operations/staff/:id/password` | Admins, no self-reset or protected target | `apps/api/src/operations/operations.module.ts:38` |
| POST `/operations/staff/:id/reactivate` | Admins, no self-reactivation or protected target | `apps/api/src/operations/operations.module.ts:39` |
| PATCH `/operations/staff/:id/menu` | Admins, no self-edit or protected target | `apps/api/src/operations/operations.module.ts:40` |
| POST `/operations/staff/:id/role` | Admins, no self-change or protected target | `apps/api/src/operations/operations.module.ts:41` |
| POST `/operations/staff/:id/deactivate` | Admins, no self-deactivation or protected target | `apps/api/src/operations/operations.module.ts:42` |

Dynamic operations areas are care, labs, stock, movements, prescriptions, invoices, appointments, expenses, staff and audit. The explicit reports route handles reports. Role identifiers and expansions are defined in `packages/access/index.js:2–63`.

## Requested access scenarios

| Scenario | Source conclusion | Runtime verification |
|---|---|---|
| Reception reads inappropriate clinical or financial data | Clinical field overexposure confirmed in SEC-01. Invoice read and payment totals are separately restricted. M-Pesa status is intentionally available to reception and admins under patient-create access. | NOT_VERIFIED |
| Clinician dispenses medication | Source requires prescriptions.dispense, granted to pharmacist/admin. An independently assigned pharmacist role permits dispensing. | NOT_VERIFIED |
| Patient reads another patient's portal records | Portal filters by the authenticated user's linked patient and takes no patient ID. Staff routes use separate role rules. | NOT_VERIFIED |
| Staff changes their own role | Service denies self-change and guards staff management. | NOT_VERIFIED |
| Deactivated staff retains access | Guard reloads current active account and session version. Deactivation increments session version. Already admitted requests need a documented consistency policy. | NOT_VERIFIED |
| Password reset invalidates other sessions | Recovery, password change and administrator reset increment the session version. Logout also invalidates account-wide sessions. | NOT_VERIFIED |
| Identifier-based unauthorized record access | Patient portal linkage constrains account access. Staff endpoints predominantly use global role/object lookups. Cross-duty field exposure and tenant limitations are tracked in SEC-01 and SEC-02. | NOT_VERIFIED |
| Clinic administrator changes protected privileges | Cannot create or manage another clinic administrator through the guarded staff functions, assign super administrator, or alter own role. Menu defaults and role-derived API permissions use separate data. | NOT_VERIFIED |

Inspect guards and reset code at `apps/api/src/auth/jwt-auth.guard.ts:23–65`, `apps/api/src/auth/auth.service.ts:42–59,111–145` and `apps/api/src/operations/operations.service.ts:191–255,336–384,394–415`. Frontend menu customization never enters the JWT or RolesGuard authorization decision in these code paths. A new endpoint annotated at controller level with ServiceAuthorized should receive a reviewed explicit action policy or an endpoint-specific service test.

## Frontend assurance

The App Router contains a root layout and predominantly client-rendered workspace. The 706-line workspace page dynamically imports four major areas, with loading components and opportunistic prefetch. The employee workspace is 535 lines. Authenticated reads start on the browser, including a concurrent four-request desk refresh with stale-result protection. The root source contains no server action or route-level loading, error and not-found components. React component rendering, a validated JPEG-only data URL and the inspected browser APIs provide some exposure reduction. Browser testing must verify hydration, keyboard focus, accessibility, mobile/tablet layout, account switching, the proxy cache and response size. Prioritize smaller workspace-specific request sets and explicit session cleanup before adding a second state framework. Evaluate a query library only where instrumentation confirms duplicated requests or invalidation problems. [Workspace page](../../apps/web/src/app/page.tsx) [Employee workspace](../../apps/web/src/app/employees.tsx) [Profile image validation](../../apps/api/src/auth/profile-photo.ts)
