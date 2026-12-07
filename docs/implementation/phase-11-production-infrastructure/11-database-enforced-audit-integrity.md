# Database-enforced audit integrity

The API can append and query `AuditLog`. The worker can append and select the inserted identifier for Prisma’s `RETURNING` clause. Application inserts keep their existing attribution and transaction boundaries.

Runtime identities cannot mutate an audit row, truncate or drop the table, or alter its constraints and triggers. Direct column permissions are cleared before grants are reapplied. `AuditLog.userId` references `User.id` with an update cascade, so the API’s column-level employee update grant excludes `User.id`. The original delete restriction on audit actors and existing application deactivation logic preserve attributable records. PostgreSQL administrators and the maintenance schema owner retain elevated capabilities.

Production Prisma initialization checks the effective login, role flags, memberships, ownership and unsafe audit grants. It checks audit constraints indirectly by denying the database privileges that could change the table and specifically rejects updates to `User.id`.

## Verified against disposable PostgreSQL

After confirming `current_database()` was `cms11_roles_test`, both real password-authenticated runtime logins passed the [direct SQL verifier](../../../infrastructure/postgres/verify-runtime.sh). Each granted audit insert succeeded with `RETURNING id` within a rolled-back test transaction. Both identities received SQLSTATE 42501 for audit update, delete, truncate, alteration and drop, for updating the linked actor ID, for persistent and temporary DDL, for assuming the schema owner or migration role, and for reading migration history. The API read permitted audit data. The worker was denied audit body reads, password and MFA material, employee updates and clinical-note reads. The API was denied encrypted outbox reads.

The [restricted application verifier](../../../apps/api/scripts/verify-production-db.cjs) used the compiled production startup privilege guard under both credentials and rejected a mismatched role. A privileged fixture session temporarily revoked API audit insertion. In the restricted service calls, the confidential patient read rejected, attempted patient creation rolled back and attempted payment posting left no payment. The grant was restored in the fixture’s cleanup. The same service paths completed with the intended grants. The restricted worker issued verification token work and recorded exactly one preverified synthetic consultation payment without contacting a provider.
