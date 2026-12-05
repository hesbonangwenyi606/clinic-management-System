# Phase 8A reconciliation and closeout

## Starting point and reproduction

The original Phase 8 baseline was `charles-dev-changes` at `ee26d35142ac89098c6692fb8e409024c087a882`. The reproduction used the uncommitted Phase 8 implementation and its 27-migration schema. The baseline financial integration fixture produced a successful authenticated checkout response while a competing patient registration held the supplied ID. A repeated status verification left the attempt in `VERIFIED_PENDING_POSTING`, with zero payments and no invoice. Removing the conflict in the fixture allowed the previous transient recovery path to post.

A controlled callback against the 27-migration schema produced these baseline results.

| Synthetic evidence                           | Baseline result                                                                                      |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Missing metadata                             | Generic mismatch issue. No independently reviewed receipt entry.                                     |
| Missing checkout identifier                  | No usable checkout association.                                                                      |
| Unknown callback token                       | No entry, as expected for unauthenticated orphan evidence. Finance had no separate unmatched intake. |
| Different received amount                    | Generic mismatch issue with the structured received amount absent.                                   |
| Earlier terminal outcome followed by success | Pending review and a callback receipt. No authorized evidence-resolution action.                     |

## Settlement and evidence

The worklist uses the existing accountant and administrator `reports.read` permission. Reception retains prompt initiation and its minimal polling response. A separate finance directory endpoint reuses the active administrative patient search and only returns identifiers, names and date of birth. Finance selects and confirms a patient explicitly. A different authoritative identification number blocks association when both sides have an ID. Names and dates can differ under documented review. No patient merge or demographic overwrite occurs.

The existing settlement transaction now accepts the authorized association. Its conditional transition, visit, invoice, payment, association review and posting audit are atomic. Replays and competing requests cannot change the winning patient after posting. The successful association keeps the minimum original identity context needed for review and drops clinical and contact details from the original registration payload.

Reviewers capture the official statement or merchant portal reference, receipt, amount in KES minor units, dated provider transaction, reason, and available checkout and merchant identifiers. Data entry records a reviewer attestation. Applying reviewed evidence requires the evidence's own checkout ID, an exact match to the checkout already recorded on the attempt, the exact amount, and authenticated checkout success. The query verifies checkout outcome only. Where the provider statement cannot supply a checkout identifier, the reviewer must retain the exception and obtain additional correlation. Raw callback payloads, authentication secrets and attachments are outside the evidence model.

Evidence can enter the unmatched queue first. A successful verified link removes it from that queue. A rejected link records the examined evidence and reason without consuming unmatched evidence. Mismatched funds, duplicate references and contradictory or unavailable outcome verification remain visible, with no new invoice payment. Reviewers can record findings without altering financial status. Once independent evidence is sufficient, a reviewer can complete posting or choose an existing patient when registration remains blocked.

Ordinary cash-paying patients can use **Register without payment** on the same registration review. The API records patient and visit atomically, with operation replay and audit records. Staff then use existing cashier/accountant invoice and cash collection workflows. Reception obtains no cash-posting capability.

## Schema and contract

Migration `20261205150000_mpesa_exception_review` adds `MpesaReview` and nullable verification and reviewed-evidence fields on `MpesaAttempt`, plus an unpaid intake request hash on `Visit`. An evidence pointer has a foreign key and unique constraint. Positive evidence amounts are enforced by PostgreSQL. The original case-folded receipt index and actor operation index remain effective. Historical fields are nullable and no evidence is backfilled. For application rollback preserve the review records and additive schema. An older application cannot act on reviewed evidence, so finish or suspend pending reviews before switching versions.

| Method and endpoint under /api/v1                | Purpose                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------- |
| GET /mpesa/reconciliation/evidence               | Paginated unmatched records                                         |
| POST /mpesa/reconciliation/evidence              | Record officially reviewed provider evidence                        |
| GET /mpesa/reconciliation/:id                    | Staff-only attempt detail and review history                        |
| POST /mpesa/reconciliation/:id/findings          | Append an attributed review finding                                 |
| POST /mpesa/reconciliation/:id/apply-evidence    | Validate and explicitly link reviewed evidence                      |
| POST /mpesa/reconciliation/:id/associate-patient | Open and post the verified consultation for an active patient       |
| GET /patients/reconciliation-directory           | Minimal administrative patient search for reviewers                 |
| POST /patients/unpaid-consultation               | Register and open an unpaid visit using existing intake permissions |

The existing verification action remains available for eligible reviewed postings. Payments enter reports only after the existing financial transaction commits. Posted receipts are visible exclusively through the associated patient's existing portal access.

## Independent review

The independent reviewer identified evidence inheriting a destination checkout, rejected links consuming an unmatched record, an overly broad patient directory projection, conflicting patient identifiers, and retaining the full registration payload. The implementation now requires the evidence checkout, preserves rejected unmatched records, bounds and narrows directory fields, rejects conflicting authoritative IDs and retains only the minimum identity review context. A second review found that a late callback could disagree with an already-reviewed receipt. The callback now checks the bound reviewed receipt, preserves contradictions before settlement, and leaves a completed payment intact. Applying evidence checks the original checkout and callback receipt again after the external query. The review was source based.

## Production acceptance

Actual Safaricom sandbox verification, approved callback infrastructure and provider receipt-provenance acceptance are separate release gates. Production Daraja remains disabled. Finance must approve the statement review procedure, funds awaiting allocation, overpayment and refund policies, expense corrections, and period close. Clinical, privacy and regulatory acceptance also remain separate. Safely retained exceptions do not imply an external refund or income posting.

## Follow-up review and checkout correlation

A checkout ID entered by finance cannot establish which attempt owns the transaction. An apply action now requires the evidence checkout to equal the one already recorded on that attempt. The original STK response or a late callback sent to the attempt-specific URL can supply that correlation. A rejected apply retains any previously accepted evidence, records the decision and leaves unclaimed evidence available for review. A late callback can still record evidence after the attempt enters the reconciliation worklist. An authenticated cancellation response cannot transition a pending attempt to a terminal state once contradictory callback details are recorded. Reception then sees the instruction to hold payment and avoid resending.

The callback token binds delivery to an attempt and the authenticated query checks the checkout outcome. Receipt, amount and transaction timestamp provenance still depends on the source that supplied each field. The automatic callback path relies on callback metadata for amount and receipt. The manual path records the official statement or portal provenance and checks the independent query outcome. The provider acceptance exercise must confirm the receipt provenance and callback infrastructure before live use. See the [Safaricom Daraja developer portal](https://developer.safaricom.co.ke/).

## Git handoff

The Phase 8A closeout resumed from an already-dirty Phase 8 and Phase 8A worktree on `charles-dev-changes`. The tracked baseline showed 22 modified files, 2,490 insertions and 388 deletions, with the two migrations and reconciliation artifacts already untracked. Initial `git diff --check` passed. There are no deletions or dependency changes. The three application and library workspaces are API, web and access.

Use these staging groups from the repository root after reviewing the combined diff. The commands cover the complete combined inventory. Both migrations and all listed Phase 8 reports are new relative to HEAD.

### Backend and database

Suggested commit message `feat(finance): preserve payment integrity and recover consultation exceptions`

```bash
git add -- .env.example apps/api/prisma/schema.prisma \
  apps/api/prisma/migrations/20261205130000_mpesa_operation_identity/migration.sql \
  apps/api/prisma/migrations/20261205150000_mpesa_exception_review/migration.sql \
  apps/api/src/billing/billing-operations.service.ts \
  apps/api/src/mpesa/mpesa.module.ts apps/api/src/mpesa/reconciliation.dto.ts \
  apps/api/src/patients/dto/create-patient.dto.ts \
  apps/api/src/patients/patients.controller.ts apps/api/src/patients/patients.service.ts \
  apps/api/src/portal/patient-portal.service.ts \
  apps/api/src/reports/operational-reports.service.ts
```

### Staff and patient interfaces

Suggested commit message `feat(web): add payment review and unpaid consultation intake`

```bash
git add -- apps/web/src/features/consultation/registration-region.tsx \
  apps/web/src/features/consultation/registration.tsx \
  apps/web/src/features/departments/operations.tsx \
  apps/web/src/features/portal/portal.tsx \
  apps/web/src/features/reports/reports.tsx \
  apps/web/src/features/reports/payment-reconciliation.tsx \
  apps/web/src/features/reports/reconciliation-detail.tsx
```

### Verification

Suggested commit message `test(finance): verify recovery, authorization and consultation settlement`

```bash
git add -- apps/api/scripts/verify-access.cjs apps/api/scripts/verify-auth-browser.cjs \
  apps/api/scripts/verify-clinical-browser.cjs apps/api/scripts/daraja-browser-fixture.cjs \
  apps/api/scripts/verify-financial-browser.cjs apps/api/scripts/verify-reconciliation-browser.cjs \
  apps/api/test/extended.integration.cjs apps/api/test/financial.integrity.integration.cjs \
  apps/api/test/mpesa-sandbox.test.cjs apps/api/test/operations.test.cjs
```

### Closeout documentation

Suggested commit message `docs(finance): record Phase 8 implementation and local verification`

```bash
git add -- README.md docs/implementation/IMPLEMENTATION_ROADMAP.md \
  docs/implementation/phase-08-financial-integrity/
```

The documentation group contains the two modified files listed in its staging command and these 16 new files under `docs/implementation/phase-08-financial-integrity/`.

- `01-baseline.md`
- `02-financial-workflow-audit.md`
- `03-financial-data-and-role-matrix.md`
- `04-billing-and-monetary-integrity.md`
- `05-payment-idempotency-and-transactions.md`
- `06-consultation-payment-and-settlement.md`
- `07-mpesa-integration-and-provider-verification.md`
- `08-payment-reconciliation.md`
- `09-reversals-refunds-and-financial-history.md`
- `10-expenses-accounting-and-reporting.md`
- `11-implementation-report.md`
- `12-verification-report.md`
- `13-migration-and-rollback.md`
- `14-independent-financial-software-review.md`
- `15-final-reconciliation-and-closeout.md`
- `PHASE_08_COMPLETION_REPORT.md`

## Local verification

Node 24.19.0 and pnpm 10.34.9 were used. Times below are elapsed wall time from the verification logs. Both browser runs exercised real Chromium UI mutations against the application with synthetic patients, a local provider simulator and Mailpit. Fixture preparation initiated STK and delivered callbacks through the controlled simulator. Review findings, patient selection, evidence submission, settlement and the cash journey used browser controls.

| Command or procedure                                             | Result                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                 | Passed, 2.0 s                                                                                                                                                                                                                                                                                                              |
| `pnpm db:generate`, `pnpm db:validate`                           | Passed, 2.1 s and 1.8 s                                                                                                                                                                                                                                                                                                    |
| `pnpm lint`, `pnpm format:check`, `pnpm typecheck`               | Passed, 4.0 s, 4.5 s and 6.9 s. Formatting found 27 unchanged legacy files.                                                                                                                                                                                                                                                |
| `pnpm test`                                                      | Passed, 10.0 s. 67 API tests, five access tests and seven web tests. Eight of the API tests cover the provider service, and the operations controller contract assertion also passed.                                                                                                                                      |
| `pnpm build`, `pnpm check`, `git diff --check`                   | Passed. Build took 2.4 s with cache. The aggregate check took 14.0 s for 11 tasks, including one access declaration check.                                                                                                                                                                                                 |
| `pnpm test:integration`, `pnpm test:integration:full`            | Both passed 22 tests against PostgreSQL, in 22.0 s and 22.8 s. The added coverage includes two reviewers choosing the same and different targets alongside ordinary polling and callback processing, losing request behavior, owner receipt visibility, and an unrelated portal account's absence of that receipt.         |
| `pnpm verify:access`                                             | Passed in 5.0 s with 247 HTTP checks, including 53 confidentiality checks. The running Nest API registered 83 routes.                                                                                                                                                                                                      |
| `pnpm db:deploy` and upgrade rehearsal                           | Fresh deployment applied all 28 migrations. The 27-to-28 upgrade rehearsal passed in 13.9 s. Historical snapshots matched, both original indexes survived, a simulated lock timeout rolled back earlier DDL in the migration and an orphan evidence link failed the FK.                                                    |
| `node apps/api/scripts/verify-auth-browser.cjs` on compiled host | Passed 40 Chromium milestones in 127.2 s. Includes the authentication, clinical, financial and reconciliation verifiers.                                                                                                                                                                                                   |
| Normal isolated Docker Compose build and run                     | API, web and migration images built in 86.7 s. Compose reached readiness, applied 28 migrations and delivered real synthetic Mailpit messages. API and web ran as UID 1000. Chromium passed 40 milestones in 126.8 s. API and web stopped with exit code 0. The dedicated Compose project volume and network were removed. |
| `pnpm audit --json`, `pnpm audit --prod --json`                  | The registry returned six advisories overall and one on a production path. Both commands returned the expected advisory exit status. The audit took 2.0 s and 2.5 s respectively.                                                                                                                                          |

The Reconciliation browser scenarios confirmed that the selected patient's receipt appears only after posting and that the internal association reason stays out of the portal. The PostgreSQL test then verified the exact reconciled reference across both the receiving and unrelated patient accounts. The recorded mismatch showed KES 125 against a KES 100 charge, no posting, a saved review finding, and later settlement only after separately reviewed exact-amount evidence. The worklist's checkout-less case held even when the submitted evidence named a successful synthetic checkout, until token-bound callback delivery supplied correlation. The retained amount and receipt information sits outside posted collections.

An initial format check could not spawn its Node subprocess under the sandbox. The authorized rerun passed. The first fresh database seed needed explicit synthetic bootstrap credentials. Earlier integration logs showed a build-output collision and the late reviewed-receipt conflict assertion. The latest runs executed serially. The new cancellation regression initially failed its fixture's exact query list because it omitted the deliberate cancellation probe. The corrected fixture includes that query. The default Docker daemon ran out of disk space while importing dependencies. The normal images subsequently built and ran under a dedicated rootless daemon backed by temporary storage. The compiled-host launcher initially pointed at the wrong Docker daemon and was rerun against the isolated database.

The local checks use controlled transport. Hosted CI and real Safaricom sandbox acceptance remain unexecuted. The registry audit reports the pre-existing production-path advisory separately from Phase 8A verification.

## Local verdict

**PHASE_08_LOCAL_COMPLETE**

Phase 9 can begin after developer review and successful hosted CI of the submitted revision. Phase 9 work has not started.
