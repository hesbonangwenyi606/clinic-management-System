# PostgreSQL and Prisma audit

Agents 5 and 14 reviewed the committed schema, migration SQL and actual query paths. Findings describe the repository baseline. Production catalog state, execution plans, restore behavior, database roles and server settings remain NOT_VERIFIED.

## Data model

UUID primary keys identify durable records. Sequence-backed patient and visit display numbers are unique and preserve legacy aliases. Optional normalized patient ID is globally unique, and a unique restricted foreign key links a portal user to a patient. User role is an enum plus additional roles, with shared application policy. Visit type and status are enums. Several departmental statuses are strings with migration-defined checks. There are no clinic, branch or membership models in the reviewed schema. Notification flows use derived alerts and external mail, without a durable notification table evidenced here.

```mermaid
erDiagram
  PATIENT ||--o{ VISIT : has
  PATIENT ||--o{ APPOINTMENT : books
  PATIENT o|--o| USER : portal_link
  USER ||--o{ AUDIT_LOG : acts
  USER ||--o{ PASSWORD_RECOVERY : requests
  VISIT ||--o{ WORKFLOW_EVENT : records
  VISIT ||--o{ CARE_ENTRY : contains
  VISIT ||--o{ LAB_ORDER : requests
  VISIT ||--o{ PRESCRIPTION : orders
  VISIT ||--o{ INVOICE : incurs
  VISIT ||--o| ADMISSION : has
  BED ||--o{ ADMISSION : houses
  ADMISSION ||--o{ ADMISSION_EVENT : records
  CARE_ENTRY o|--o{ RECORD_AMENDMENT : corrects
  LAB_ORDER o|--o{ RECORD_AMENDMENT : corrects
  STOCK_ITEM ||--o{ STOCK_MOVEMENT : tracks
  STOCK_ITEM ||--o{ PRESCRIPTION : supplies
  INVOICE ||--o{ PAYMENT : receives
  INVOICE o|--o| MPESA_ATTEMPT : reconciles
  PAYMENT ||--o| PAYMENT_REVERSAL : reverses
  USER ||--o{ EXPENSE : records
```

Most actor and domain references restrict deletion. Workflow events cascade with visit deletion. Password recovery cascades with user deletion. Amendments are append-only at the service level and the migration enforces exactly one amendment target. Database migration checks enforce positive invoice, payment and prescription quantity, nonnegative stock and reorder level, permitted department/status values, and consistency of portal role and patient link. Payment and expense references are unique, as are each payment reversal and active bed assignment. These are static constraints verified in [schema](../../apps/api/prisma/schema.prisma#L120), [initial module checks](../../apps/api/prisma/migrations/20261116120000_clinic_modules/migration.sql#L142), [workflow integrity migration](../../apps/api/prisma/migrations/20261117090000_workflow_integrity/migration.sql#L154) and [portal/expense migration](../../apps/api/prisma/migrations/20261116140000_patient_portal_expenses/migration.sql#L22).

## Transactions and query patterns

- Dispensing reads prescription and batch, checks expiry and availability, updates stock, appends movement and updates prescription in one Serializable transaction with audit. Manual payment reads the invoice and non-reversed payments, checks balance and appends payment in the same Serializable pattern. The central helper maps serialization failures to HTTP conflict for explicit refresh. Patient archive, visit create and M-Pesa reconciliation have separate transaction code and require consistent conflict classification and recovery. [Operations helper](../../apps/api/src/operations/operations.service.ts#L27), [stock and payments](../../apps/api/src/operations/operations.service.ts#L134), [M-Pesa fulfillment](../../apps/api/src/mpesa/mpesa.module.ts#L164)
- Existing visit status/arrival, visit/patient creation dates, lab status/creation, creation timestamps, payment invoice, and audit actor/entity indexes are aligned to common filters and joins. Patient/visit name searches use case-insensitive substrings that ordinary B-tree indexes cannot generally accelerate. Test selectivity first, index only demonstrated hot queries. The visit status-first index is a candidate mismatch for date-only visit flow reports. Sorted and counted payment queries may benefit from observed composite or covering plans. A partial active-bed unique index is already present. [Visit list](../../apps/api/src/visits/visits.service.ts#L26), [patient search](../../apps/api/src/patients/patients.service.ts#L49), [report queries](../../apps/api/src/operations/operations.service.ts#L417)
- Capture plans against a disposable, seeded database with normal statistics and dataset skew. Inspect visits by date/status, text search, pending prescriptions, admission occupancy, payment balance and broad reports. Collect buffers, row estimates, sort spills and lock wait metrics for representative reads. Plan capture and hot-index recommendations are NOT_VERIFIED. Use read-only diagnostic queries for staging baseline.
- One global Prisma provider connects and disconnects with module lifecycle. Multiply the measured per-instance pool cap by API and workers, reserve migration, backup and operator capacity, and confirm peak usage. Start with direct private PostgreSQL and an explicit per-process pool budget. Consider PgBouncer after measured saturation or more replicas, rehearsing the exact Prisma connection mode and maintaining a direct migration path. [Prisma service](../../apps/api/src/prisma/prisma.service.ts#L4), [Prisma module](../../apps/api/src/prisma/prisma.module.ts)
- Financial values are integer cents, without a floating-point column. The DTO caps input at 1,000,000,000 cents and PostgreSQL Int is signed 32-bit. Validate cumulative totals and Prisma/JavaScript numeric representation at volume, use explicit KES policy or currency columns before currency expansion, and keep accounting-day reporting in Africa/Nairobi. [Operations DTO](../../apps/api/src/operations/operations.dto.ts#L36), [report filters](../../apps/api/src/reports/report-filters.ts#L11)

## Findings

| ID | Agent | Severity | Status | Current behavior and impact | Recommended change, dependencies, estimate and acceptance |
|---|---|---|---|---|---|
| DB-01 | 5 | P1 | VERIFIED_DEFECTIVE | Visit deletion cascades workflow events when no listed dependent records exist, while update can rewrite even closed or archived visit type and reason. Audit entries capture action and identifier only. Lifecycle history can be lost or changed without preserved before/after content. [Visit update and remove](../../apps/api/src/visits/visits.service.ts#L74), [schema](../../apps/api/prisma/schema.prisma#L320) | Define clinical retention and archive rules with clinical lead; prevent ordinary edits after closure, append corrections, and use a restricted application role. 2–4 engineering days. Accept when workflow-only visits retain history, protected fields cannot be changed through generic edits, and approved corrections retain original values and actor. |
| DB-02 | 5 | P1 | VERIFIED_PARTIAL | Serializable service checks guard duplicate dispensing and overpayment, and row checks guard nonnegative stock and positive amounts. There is no unique prescription foreign key on the stock movement or database guarantee that alternate invoice writers preserve the payment aggregate. Active admission is unique per visit and bed, with same-patient protection at service level. [Schema](../../apps/api/prisma/schema.prisma#L210), [bed index](../../apps/api/prisma/migrations/20261117090000_workflow_integrity/migration.sql#L154), [operations writes](../../apps/api/src/operations/operations.service.ts#L144), [admit](../../apps/api/src/workflows/workflows.service.ts#L35) | Add a typed unique dispense-to-movement link and consistent state checks, define a single serialized invoice write path and protect it with grants and reconciliation, and validate per-patient active occupancy with the inpatient state design. 3–5 days after ledger and admission decisions. Accept with duplicate/parallel attempts and invariant queries proving one movement, bounded payments and one active admission. |
| DB-03 | 5 | P1 | NOT_VERIFIED | The patient ID migration normalizes existing values and creates a unique index. Distinct pre-normalization values can collide. Display number migrations backfill and add sequences. Target data distribution, locks and migration drift were not evaluated against a verified database. [Patient ID migration](../../apps/api/prisma/migrations/20261130210000_unique_patient_id_number/migration.sql#L1), [visit numbers](../../apps/api/prisma/migrations/20261128140000_short_visit_numbers/migration.sql), [patient numbers](../../apps/api/prisma/migrations/20261128110000_short_patient_numbers/migration.sql) | Rehearse clean and representative upgrade paths in isolated PostgreSQL, preflight normalized duplicates and measure backfill locks. 1–2 days plus backup owner. Accept with validated constraints, unchanged historical references, tested compatible app rollback, and a documented duplicate resolution process. |

## Backups and recovery

The [backup script](../../scripts/database-backup.cjs#L12) supports custom-format dumps, archive listing and disposable restore drills. The restore command uses destructive cleanup and the suffix check is only a confirmation guard. Provision an independently verified isolated target and do controlled restore drills. Archive listing checks readability and neither verifies dataset completeness nor proves RTO or RPO. Production requires encrypted off-site backup, role/grant recreation, retention and monitoring. Start with the approved RPO/RTO, then choose backup frequency and whether WAL archiving or managed PITR is needed. The infrastructure audit carries the operational release gate.
