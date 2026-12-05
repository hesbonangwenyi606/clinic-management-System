# Migration and rollback

`20261205130000_mpesa_operation_identity` adds nullable metadata and two indexes in a transaction with a five-second lock timeout. The new columns preserve existing attempt rows and the prior 26 migration files. Prisma does not model PostgreSQL expression/partial indexes in this schema. Preserve the index in subsequent migrations.

Before deployment, inspect duplicates by grouping `UPPER(BTRIM("reference"))` for `"method" = 'MPESA_RECORDED'` and checking `HAVING COUNT(*) > 1`. Resolve each conflict under financial-owner review with original records accessible. Also inspect nonpositive values, invoices whose active payments exceed their charges, unmatched provider evidence and missing identifiers. No historical normalization or deletion is performed during migration.

Schedule a short quiet window for index creation. A conflicting row or lock timeout rolls back the migration transaction. Review Prisma migration status and resolve an unsuccessfully applied migration only after confirming the database state. During application rollback preserve the additive columns and indexes and reconcile attempts posted while the new version was running. Restoring an older application loses its ability to act on the new attempt states.

The isolated upgrade test applied migrations 1–26, inserted historical invoice, payment, correction and expense records, then verified that a case-variant M-Pesa reference blocked migration and rolled back the DDL. After removing the injected synthetic conflict, Prisma applied migration 27 and the historical row snapshots matched byte-for-byte.

## Phase 8A additive upgrade

`20261205150000_mpesa_exception_review` upgrades the 27-migration schema with nullable review pointers, provider verification timestamps, bounded exception metadata, a review table and an intake request hash. The upgrade rehearsal preserved historical rows, checked existing operation and receipt indexes, and tested rollback on a contended migration lock. The new evidence foreign key rejected an orphan link. Preserve the migration and review rows during application rollback.
