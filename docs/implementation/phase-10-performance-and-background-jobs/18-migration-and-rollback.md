# Migration and rollback

Three additive migrations follow the 30 committed Phase 9 migrations.

| Migration                                      | Change                                                                              | Lock considerations                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `20261206100000_auth_email_outbox`             | Encrypted transient email work, shape checks, user reference and discovery indexes. | Creates a new table and references the user table.      |
| `20261206110000_mpesa_reconciliation_schedule` | Nullable `reconciliationAfter` and composite scheduling index.                      | Alteration and index build can block concurrent access. |
| `20261206120000_phase10_visit_arrival_index`   | Visit date and stable ID index for operations reporting.                            | Standard index build can block table writes.            |

Each migration sets a five-second PostgreSQL lock acquisition timeout inside an explicit transaction. Large installations must estimate index build time from a representative dataset and schedule a suitable maintenance window.

1. Check the exact database target and take a recoverable backup through the approved workflow.
2. Run `pnpm db:deploy` against that database, or run the established Compose migration service with its validated configuration.
3. Confirm all migration records and application readiness before starting workers. Use the same database, Redis namespace and outbox encryption key across worker and API replicas.
4. Start the worker, inspect `node dist/jobs/status.js`, and verify accepted SMTP submission and a controlled reconciliation job using synthetic data.

For application rollback, stop workers and quiesce writes. Keep the additive schema and pending mail and reconciliation records. The Phase 9 application does not consume Phase 10 mail work, so restore the compatible worker/API pair before pending links expire or use the authorized reissue workflow. Continue to review pending payment evidence through approved financial procedures. A key change requires coordination so the restored worker can decrypt unexpired outbox work.

If Prisma records a failed migration, inspect its state and PostgreSQL logs first. When the explicit SQL transaction rolled back and the migration was never applied, resolve only the confirmed failed migration with `prisma migrate resolve --rolled-back <name>` and retry after clearing lock contention. Use a forward fix for an applied migration. Preserve historical migrations and clinical, financial and audit records.

Fresh application of all 33 migrations succeeded on PostgreSQL 16 in two disposable test databases. The separate upgrade run applied the 30 migrations from Phase 9 revision `9c80950a7d8caf79a0c13a397ce15c2944456d30`, inserted a synthetic patient sentinel, then applied the three Phase 10 migrations. PostgreSQL confirmed 33 completed migration records and the existing sentinel remained present.
