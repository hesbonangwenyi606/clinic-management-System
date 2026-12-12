# Database and background job performance

Phase 10 reported a 6.797 to 0.164 ms reduction for the indexed arrival query and bounded the patient-flow preflight by visit and dependent-event count. The accepted result retains its repeatable-read snapshot, which includes nested relation hydration. See [historical plans](../phase-10-performance-and-background-jobs/11-database-performance-and-indexing.md). Phase 14 observed elevated patient-flow p95 and evidence of sensitivity to concurrent load. No new index or data-projection change was justified by the observed HTTP sample alone.

API and worker Prisma pools default to 8 and 4 per process with a five-second checkout timeout. Budget the configured peak as `8 × API replicas + 4 × worker replicas` plus actual backup, monitoring, migration, administration and reserved recovery connections. The production Compose default is 100 PostgreSQL connections. The medium fixture used 40 database connections as the upper cap and 64 MiB shared buffers. The report sampler observed six to seven concurrent connections on the first profiles, including the sampler. This evidence supports retaining current defaults pending peak measurement.

The distributed Redis test verifies shared counter correctness. Worker correctness and durable reconciliation are covered by integration and historical dependency recovery. No sustained queue throughput, Redis growth, backlog age or connection-pressure recovery limit was established. A representative fixture must track API and worker separately and capture event-loop delay, queue depth, PostgreSQL waits, CPU, memory and disk for the entire workload and recovery.

## Medium query plan probe

A separate disposable PostgreSQL 16.16 fixture ran `EXPLAIN (ANALYZE, BUFFERS)` against the bounded patient-flow preflight and the filtered audit projection. The Nairobi week matched 2,016 visits and 5,040 dependent events. The preflight executed in 70.485 ms. It used the arrival bitmap index followed by a sort, and indexed lookups into workflow events and care entries. The audit query fetched 51 rows via a backward ordering index scan with five shared-buffer hits and 0.086 ms execution time. This seed has low action selectivity, so the planner's preferred audit path may differ on other data.

The single-request preflight explains only part of end-to-end report latency. Measure relation hydration, connection waits and serialization under contention before tuning limits or adding an index. The isolated SQL and launcher are in `infrastructure/performance`.
