# Concurrency and reliability verification

PostgreSQL integration exercises concurrent financial, admission, bed lifecycle and stock invariants. Rejected operations are checked against database state in the domain suites. `apps/api/scripts/verify-distributed-limits.cjs` verifies two-instance Redis coordination. Phase 13's checked-in `infrastructure/verification/verify-dependency-recovery.sh` covers isolated dependency recovery, while release startup and recovery have separate scripts and unit tests.

The read benchmark is a bounded probe without provider traffic, worker processes or dependency interruption. API/worker restart, PostgreSQL and Redis interruption, SMTP/Daraja failures, connection pressure and alerting while a representative mixed workload is active remain unmeasured. Findings from Phase 13 remain linked as historical evidence.
