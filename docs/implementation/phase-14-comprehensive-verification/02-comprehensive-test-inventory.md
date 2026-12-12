# Comprehensive test inventory

Each row names the existing automated test or historical exercise, its Phase 14 evidence and the remaining verification. A passing suite establishes its named assertions.

| Area                                  | Risk | Existing exercise and current result                                                                                                                                                     | Gap and required follow-up                                                           |
| ------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Identity and sessions                 | High | Invites, password and email changes, reset, MFA, expiry and revocation in PostgreSQL integration and browser flows. See [identity](07-authentication-and-authorization-verification.md). | Complete token-purpose and browser account-switching matrix.                         |
| Roles, endpoints and confidentiality  | High | Shared policy parity, compiled route policy, 276 live assertions including role changes and direct requests.                                                                             | Enumerate every role/route/method combination not covered by the assertions.         |
| Clinical and inpatient                | High | Workflow, extended and database-integrity suites exercise outpatient treatment, admissions and competing writes. See [clinical](09-clinical-workflow-regression.md).                     | Witness remaining exception journeys with clinical owners.                           |
| Finance and M-Pesa                    | High | Financial integrity and background integration exercise replay, conflicts, rollback and simulated reconciliation. See [financial](10-financial-and-mpesa-verification.md).               | Under-load worker interruptions and provider acceptance.                             |
| Inventory and procurement             | High | Dispense and stock invariants in compiled tests and database integration. See [inventory](11-inventory-and-procurement-verification.md).                                                 | Procurement journey and mixed adjustment/dispense workload.                          |
| Audit and privacy                     | High | Scoped export, attribution, archive, failed required writes and live coverage. See [privacy](12-audit-and-privacy-verification.md).                                                      | Full restored-data exercise and organization approval.                               |
| Browser and accessibility             | High | Compiled-host hosted gate and local profiling. See [browser](13-frontend-and-browser-verification.md) and [accessibility](14-accessibility-and-responsive-verification.md).              | Complete manual keyboard, screen reader and cross-browser matrix.                    |
| Performance and background processing | High | Bounded service and HTTP samples and distributed limiter verification. See [capacity](17-performance-and-capacity-results.md).                                                           | Sustained mixed workload including writes, utilization and job age.                  |
| Monitoring and dependency recovery    | High | Production/operational configuration jobs passed at start SHA. See [infrastructure](21-production-infrastructure-regression.md).                                                         | Repeat authenticated runtime telemetry and alerts under load.                        |
| Backup and restore                    | High | Signed recovery rehearsal in Phase 13. See [capacity](20-backup-and-restore-capacity.md).                                                                                                | Representative backup while handling traffic.                                        |
| Supply chain and deployment           | High | Manifest and guarded release mechanisms. See [release](05-supply-chain-and-release-verification.md).                                                                                     | Candidate security clearance and authenticated publication, deployment and rollback. |

## Observed API registrations

The local Nest startup log recorded 90 unique method/path registrations. The evidence column links the suite family for the route. A registration only proves discovery. Filter inputs, permission combinations and manual exercises still require the corresponding case-level evidence. Confidential reads and every mutation are high risk by default.

| Method | Route                                                | Evidence family                                                             |
| ------ | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| POST   | `/api/v1/auth/email-verification`                    | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/email-verification/resend`             | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/invitation/activate`                   | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/invitation/resend`                     | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/login`                                 | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/logout`                                | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| GET    | `/api/v1/auth/me`                                    | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/mfa`                                   | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/mfa/reset`                             | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/password`                              | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/password-recovery`                     | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/auth/password-recovery/reset`               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| PATCH  | `/api/v1/auth/profile`                               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| GET    | `/api/v1/health/live`                                | [Suite and open cases](21-production-infrastructure-regression.md)          |
| GET    | `/api/v1/health/metrics`                             | [Suite and open cases](21-production-infrastructure-regression.md)          |
| GET    | `/api/v1/health/ready`                               | [Suite and open cases](21-production-infrastructure-regression.md)          |
| POST   | `/api/v1/mpesa/callback/:token`                      | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/mpesa/consultation`                         | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/mpesa/consultation-fee`                     | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/mpesa/consultation/:id`                     | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/mpesa/reconciliation`                       | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/mpesa/reconciliation/:id`                   | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/mpesa/reconciliation/:id`                   | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/mpesa/reconciliation/:id/apply-evidence`    | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/mpesa/reconciliation/:id/associate-patient` | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/mpesa/reconciliation/:id/findings`          | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/mpesa/reconciliation/evidence`              | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/mpesa/reconciliation/evidence`              | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/operations/:area`                           | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/operations/access/menus`                    | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| PATCH  | `/api/v1/operations/access/menus`                    | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/appointments`                    | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/appointments/:id/status`         | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/operations/audit-events`                    | [Suite and open cases](12-audit-and-privacy-verification.md)                |
| GET    | `/api/v1/operations/audit-events/:id`                | [Suite and open cases](12-audit-and-privacy-verification.md)                |
| POST   | `/api/v1/operations/care`                            | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/operations/dashboard`                       | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/expenses`                        | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/operations/invoices`                        | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/operations/invoices/:id/payments`           | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| POST   | `/api/v1/operations/labs`                            | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/labs/:id/result`                 | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/operations/patient-flow`                    | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/operations/portal`                          | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/operations/prescriptions`                   | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/prescriptions/:id/dispense`      | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/operations/reports`                         | [Suite and open cases](10-financial-and-mpesa-verification.md)              |
| GET    | `/api/v1/operations/role-access/:role`               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| PATCH  | `/api/v1/operations/role-access/:role`               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/operations/staff`                           | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| DELETE | `/api/v1/operations/staff/:id`                       | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| PATCH  | `/api/v1/operations/staff/:id`                       | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/staff/:id/deactivate`            | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| PATCH  | `/api/v1/operations/staff/:id/menu`                  | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/staff/:id/password`              | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/staff/:id/reactivate`            | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/staff/:id/role`                  | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/operations/stock`                           | [Suite and open cases](11-inventory-and-procurement-verification.md)        |
| POST   | `/api/v1/operations/stock/:id/movements`             | [Suite and open cases](11-inventory-and-procurement-verification.md)        |
| GET    | `/api/v1/patients`                                   | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/patients`                                   | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| DELETE | `/api/v1/patients/:id`                               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| GET    | `/api/v1/patients/:id`                               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| PATCH  | `/api/v1/patients/:id`                               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| GET    | `/api/v1/patients/reception-alerts`                  | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| GET    | `/api/v1/patients/reconciliation-directory`          | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| GET    | `/api/v1/patients/summary`                           | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| POST   | `/api/v1/patients/unpaid-consultation`               | [Suite and open cases](07-authentication-and-authorization-verification.md) |
| GET    | `/api/v1/privacy/patients/:id/export`                | [Suite and open cases](12-audit-and-privacy-verification.md)                |
| GET    | `/api/v1/privacy/patients/:id/requests`              | [Suite and open cases](12-audit-and-privacy-verification.md)                |
| POST   | `/api/v1/privacy/patients/:id/requests`              | [Suite and open cases](12-audit-and-privacy-verification.md)                |
| PATCH  | `/api/v1/privacy/requests/:id`                       | [Suite and open cases](12-audit-and-privacy-verification.md)                |
| GET    | `/api/v1/visits`                                     | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/visits`                                     | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| DELETE | `/api/v1/visits/:id`                                 | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| PATCH  | `/api/v1/visits/:id`                                 | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/visits/:id/history`                         | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/visits/:id/status`                          | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/visits/summary`                             | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/workflows/admissions`                       | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/workflows/admissions`                       | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/workflows/admissions/:id/discharge`         | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/workflows/admissions/:id/transfer`          | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/workflows/beds`                             | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/workflows/beds`                             | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/workflows/care/:id/amendments`              | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/workflows/chart/:id`                        | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| GET    | `/api/v1/workflows/clinicians`                       | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/workflows/labs/:id/amendments`              | [Suite and open cases](09-clinical-workflow-regression.md)                  |
| POST   | `/api/v1/workflows/payments/:id/reverse`             | [Suite and open cases](09-clinical-workflow-regression.md)                  |
