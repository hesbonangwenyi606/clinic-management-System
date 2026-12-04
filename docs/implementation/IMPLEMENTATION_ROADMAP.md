# Active implementation roadmap

The [historical audit](../production-readiness/PRODUCTION_READINESS_REPORT.md) remains the baseline. The deployment target is one isolated clinic with synthetic data only for staging. Hosting and domain are open, live M-Pesa is disabled, and multi-tenant isolation is deferred. Verify isolation of the clinic network, credentials, databases, backups and deployment before release.

Testing and review occur throughout. Keep all production blockers open until remediation is independently verified. After authorization, independent identity, clinical integrity and infrastructure design can be prepared in parallel. Infrastructure, release and recovery rehearsals can overlap with application verification when artifacts are stable. Phase 15 requires the preceding safety gates, and Phase 16 requires separate owner approval.

| Phase                                                | Scope                                                                                                                                           | Acceptance                                                                       | Implementation / verification                           |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 0 — Production readiness audit                       | Historical evidence and release gates                                                                                                           | Audit and defect register published                                              | Historical complete / audit recorded                    |
| 1 — Turborepo monorepo and engineering foundation    | pnpm, Turbo, boundaries, tooling, Docker and CI                                                                                                 | Frozen install, build, checks, isolated runtime and database proof               | Locally complete / Phase 1C verified, hosted CI pending |
| 2 — Critical authorization                           | Clinical response projections, field-level authorization and patient confidentiality                                                            | Role matrix, negative access tests and clinician-approved payloads               | Pending / open                                          |
| 3 — Database and clinical integrity                  | Prisma constraints, inpatient lifecycle, history, transactions and concurrency                                                                  | Migration rehearsal, rollback and concurrent lifecycle checks                    | Pending / open                                          |
| 4 — Authentication and security                      | Password policy, provisioning, MFA, sessions, CSRF, throttling, recovery and dependencies                                                       | Negative identity and abuse tests plus documented residual advisory decisions    | Pending / open                                          |
| 5 — Backend architecture                             | Nest domain boundaries, DTOs, API versioning, OpenAPI, errors and configuration                                                                 | Contract generation and compatibility checks for consumers                       | Pending / open                                          |
| 6 — Frontend architecture                            | Routes, feature ownership, state, errors, loading, accessibility and HTTP client                                                                | Browser, accessibility and role-specific acceptance                              | Pending / open                                          |
| 7 — Clinical workflow improvements                   | Laboratory, pharmacy, triage, clinical history, inpatient, recovery, catering and handoffs                                                      | Clinician-approved workflows with safe amendments and histories                  | Pending / open                                          |
| 8 — Billing and financial integrity                  | Ledger, reversals, reconciliation, M-Pesa and reports                                                                                           | Finance-approved period reconciliation and provider sandbox proof                | Pending / open                                          |
| 9 — Audit and privacy                                | Sensitive access logging, retention, export controls, integrity and governance                                                                  | End-to-end audit coverage and approved data governance evidence                  | Pending / open                                          |
| 10 — Redis, background jobs and performance          | Backend Redis, BullMQ and worker entry point, email, notifications, reports, payment jobs, queries, caching and pooling                         | Retry and idempotency proof plus load and query measurements                     | Pending / open                                          |
| 11 — Production infrastructure                       | Images, Compose, Nginx, HTTPS/TLS, private networks, database and Redis hardening, firewall, secrets and optional independent backend processes | Isolated single-clinic topology, hardened ingress and separate scoped identities | Pending / open                                          |
| 12 — CI/CD and release automation                    | Quality gates, GHCR, immutable release promotion, deployment and rollback                                                                       | Witnessed same-artifact promotion and rollback                                   | Pending / open                                          |
| 13 — Monitoring, backups and operational reliability | Redacted logs, monitoring, alerting, encrypted off-site backup, restore and runbooks                                                            | Timed witnessed recovery and alert proof                                         | Pending / open                                          |
| 14 — Comprehensive verification                      | Unit, integration, browser, security, clinical, financial, load and recovery verification                                                       | Cross-functional approval against exact release artifact                         | Pending / open                                          |
| 15 — Restricted synthetic staging deployment         | Hosting and domain selection, restricted deployment, synthetic data and operational acceptance                                                  | Restricted same-origin staging run with no live payments                         | Pending / open                                          |
| 16 — Controlled clinical production release          | Clinical, privacy, security, financial, operational and recovery acceptance, controlled release and monitoring                                  | Signed clinical-data release and operational monitoring                          | Pending / open                                          |

Phase 1C uses Node.js 24.19.0 with a workspace engine range of `>=24.19.0 <25`. See the [runtime and Git closeout](phase-01-monorepo/08-runtime-compatibility-and-git-closeout.md) for the local evidence. Hosted CI on the reviewed commit remains the integrated Phase 1 acceptance gate.

## Findings

Each item inherits its phase acceptance criteria and the case-specific acceptance linked in the [defect register](../production-readiness/09-defect-register.md). Phase-level dependencies are listed below. Audit verification records the original evidence, while remediation evidence remains open.

| ID      | Severity | Phase | Remaining risk                                     | Implementation                                       | Historical verification |
| ------- | -------- | ----: | -------------------------------------------------- | ---------------------------------------------------- | ----------------------- |
| SEC-01  | P0       |     2 | Confidentiality                                    | Open                                                 | VERIFIED_DEFECTIVE      |
| CL-01   | P0       |     3 | Unsafe occupancy                                   | Open                                                 | VERIFIED_DEFECTIVE      |
| SEC-02  | P0       |    11 | Clinic-wide data exposure                          | Deferred capability. Isolated release proof required | VERIFIED_MISSING        |
| OPS-01  | P0       |    11 | Unverified safe hosting                            | Open                                                 | VERIFIED_PARTIAL        |
| OPS-02  | P0       |    13 | Irrecoverable patient records                      | Open                                                 | VERIFIED_PARTIAL        |
| PRIV-01 | P0       |     9 | Unapproved processing                              | Open                                                 | NOT_VERIFIED            |
| SEC-03  | P1       |     4 | Account takeover                                   | Open                                                 | VERIFIED_DEFECTIVE      |
| SEC-04  | P1       |     4 | Admin compromise                                   | Open                                                 | VERIFIED_MISSING        |
| SEC-05  | P1       |     4 | Weaker mutation and account protection             | Open                                                 | VERIFIED_PARTIAL        |
| SEC-06  | P1       |     4 | Recovery exposure                                  | Open                                                 | VERIFIED_PARTIAL        |
| SEC-07  | P1       |     9 | Weak incident evidence                             | Open                                                 | VERIFIED_PARTIAL        |
| DB-01   | P1       |     3 | History integrity                                  | Open                                                 | VERIFIED_DEFECTIVE      |
| DB-02   | P1       |     3 | Inconsistent writes                                | Open                                                 | VERIFIED_PARTIAL        |
| DB-03   | P1       |     3 | Failed or blocking deploys                         | Open                                                 | NOT_VERIFIED            |
| CL-02   | P1       |     7 | Unclear orders/results                             | Open                                                 | VERIFIED_PARTIAL        |
| FIN-01  | P1       |     8 | Unresolved payments                                | Open                                                 | VERIFIED_PARTIAL        |
| FIN-02  | P1       |     8 | Inconsistent period totals                         | Open                                                 | VERIFIED_DEFECTIVE      |
| OPS-03  | P1       |    11 | Wide blast radius                                  | Open                                                 | VERIFIED_DEFECTIVE      |
| OPS-04  | P1       |    12 | Untracked deployment risk                          | Open                                                 | VERIFIED_PARTIAL        |
| OPS-05  | P1       |    13 | Delayed incident response                          | Open                                                 | VERIFIED_PARTIAL        |
| PERF-01 | P1       |    10 | Report latency and DB load                         | Open                                                 | VERIFIED_DEFECTIVE      |
| PRIV-02 | P1       |     9 | Uncontrolled sensitive copies                      | Open                                                 | VERIFIED_PARTIAL        |
| QA-01   | P1       |    14 | Workflow defects escape                            | Open                                                 | VERIFIED_PARTIAL        |
| DEP-01  | P1       |     4 | Build and runtime exposure depends on reachability | Open                                                 | VERIFIED_DEFECTIVE      |
| SEC-08  | P2       |     6 | Shared workstation risk                            | Open                                                 | VERIFIED_PARTIAL        |
| CL-03   | P2       |     7 | Split patient histories                            | Open                                                 | VERIFIED_PARTIAL        |
| OPS-06  | P2       |     1 | Image size and extra attack surface                | Partial, gate open                                   | VERIFIED_PARTIAL        |
| PERF-02 | P2       |    10 | Contention and client load                         | Open                                                 | VERIFIED_PARTIAL        |
| PERF-03 | P2       |    10 | Fragile scaling and email delay                    | Open                                                 | VERIFIED_PARTIAL        |
| PERF-04 | P2       |    10 | Unknown capacity                                   | Open                                                 | NOT_VERIFIED            |
| ARCH-01 | P2       |     5 | Higher regression risk                             | Open                                                 | VERIFIED_PARTIAL        |
| WEB-01  | P2       |     6 | UX, state and disclosure regressions               | Open                                                 | VERIFIED_PARTIAL        |
| ARCH-02 | P3       |     1 | Reduced reproducibility                            | Partial, gate open                                   | VERIFIED_PARTIAL        |

## Dependencies and handoffs

- Phase 1 precedes the authorization implementation. Phase 2 supplies approved projections to backend and frontend work. Phase 3 supplies clinical lifecycle and history invariants to Phases 7 and 8.
- Phase 4 supplies identity and dependency remediation to release gates. Phase 5 supplies DTOs and OpenAPI evidence to Phase 6. Phase 9 supplies release governance and access audit requirements.
- Phase 10 follows domain correctness and baseline measurements. Redis and workers stay in apps/api. Phases 11–13 supply immutable, recoverable, isolated runtime evidence to Phase 14 and synthetic staging.
- Phase 16 depends on successful Phase 15 and separate real-data governance, clinical, financial, security and operational approvals.

Phase 1B reconciled the access verifier with the owner-approved clinician department matrix. The isolated live suite passed all three roles. QA-01 remains open for broader release verification, and SEC-01 remains open for Phase 2. Patient-level scope and response-field approval are separate Phase 2 work. See the [Phase 1B report](phase-01-monorepo/07-final-remediation-report.md).
