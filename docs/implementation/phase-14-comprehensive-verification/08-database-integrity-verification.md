# Database integrity verification

The PostgreSQL fixture checked the actual database name before applying 33 migrations. PostgreSQL integration covers lifecycle transitions, competing admissions, stock and payment invariants, financial idempotency and rollback. The schema and migrations preserve relations, uniqueness, constraints, audit protection and migration history. See `apps/api/test/database-integrity.integration.cjs`, `apps/api/test/financial.integrity.integration.cjs` and `apps/api/prisma/migrations`.

The local integration fixture uses its disposable owner account. The production privilege checks have a separate entry point in `infrastructure/postgres/verify-runtime.sh`. Fresh final-image evidence for runtime DDL, audit update/delete, truncate, migration and backup-grant restrictions is tracked in [infrastructure regression](21-production-infrastructure-regression.md).
