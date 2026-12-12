# Inventory and procurement verification

Compiled and PostgreSQL suites exercise stock movements, dispensing, concurrent operations, rollback and rejection of insufficient stock. The force-rollback and competing writes live in `apps/api/test/database-integrity.integration.cjs`. Source enforcement includes the medication and inventory services and the Prisma constraints. The medium fixture exercised the pharmacy read queue. Its final warmup was throttled, so no trustworthy standalone pharmacy latency was captured in that run.

The complete procurement journey, expired lot usability and mixed dispensing/adjustment performance still need witnessed coverage.
