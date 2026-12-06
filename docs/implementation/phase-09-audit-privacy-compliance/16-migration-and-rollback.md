# Migration and rollback

The two Phase 9 migrations run inside transactions with a five-second PostgreSQL lock timeout. Migration 29 adds nullable audit attribution, correlation and patient fields, structured field and role lists, constraints and two audit ordering indexes. Migration 30 introduces the privacy request table, restrictive relationships and review-state checks. Existing historical migrations are unchanged. Historical actor context remains unknown where it was never recorded.

Prefer forward recovery. On a lock timeout, inspect outstanding activity, allow the transaction to finish, and resolve the failed migration state before retrying through the established Prisma deployment procedure. Preserve completed audit and privacy request data. Application rollback must account for provider and system audit rows with null user IDs. Phase 8A's non-null client model cannot safely be assumed to read them. Preserve the Phase 9 schema and use a compatible application build when recovering. Restore a backup only under the clinic's recovery and reconciliation procedures.

## Verification evidence

Fresh deployment and upgrade of the 28-migration Git baseline reached 30 migrations. The upgrade preserved the original actor link and unknown context on a synthetic historical audit row, together with linked patient and visit history, a cash payment and a reconciliation review. PostgreSQL rejected an employee audit event without a user ID. The isolated schema-owner account reported both direct UPDATE and DELETE privileges.

With 50,000 synthetic audit events, PostgreSQL used the ordering index for timestamp and ID paging, the action and ordering index when filtering by action, and the existing resource index for targeted lookup. Observed execution times for these three identifier-only test queries were 0.086, 0.122 and 0.057 ms. Those timings do not establish production performance.

Actor filtering used the existing actor and timestamp index with an incremental sort and executed in 0.083 ms for the 51-row query. In a separate baseline database, an exclusive table lock caused the audit migration to time out. The transaction rolled back without creating the audit columns, and a normal deployment after releasing the lock applied both migrations.
