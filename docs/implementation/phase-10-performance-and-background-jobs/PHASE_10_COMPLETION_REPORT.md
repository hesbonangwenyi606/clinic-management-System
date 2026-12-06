# Phase 10 completion report

## A–C. Executive summary, starting state and findings

Phase 10 introduces shared Redis rate limiting, a BullMQ worker, encrypted PostgreSQL email work, automatic discovery of eligible sandbox M-Pesa attempts, bounded report expansion and visibility-aware polling. The original defects and targeted changes are documented with the starting revision and the exact Phase 9 hosted run. See [baseline](01-baseline.md), [audit](02-performance-and-scalability-audit.md) and [implementation](16-implementation-report.md).

## D–J. Redis, worker, durable delivery and maintenance

- [Redis configuration and outages](04-redis-infrastructure.md)
- [Distributed rate limiting](05-distributed-rate-limiting.md)
- [Worker entry point, queue and lifecycle](06-bullmq-and-worker-architecture.md)
- [Durable handoff, leases and retries](07-durable-job-delivery-and-idempotency.md)
- [Account email delivery](08-background-email-delivery.md)
- [M-Pesa discovery, financial posting and exceptions](09-automatic-mpesa-reconciliation.md)
- [Maintenance schedules and retention](10-scheduled-maintenance.md)

## K–M. PostgreSQL, frontend and benchmarks

The query path for the one-day arrival selection went from 6.797 ms to 0.164 ms in PostgreSQL. The application report comparison used the same synthetic medium fixture, five direct service callers and five-second samples in one environment. Timings include serialization. Throughput is completed calls per second.

| Workflow          | Dataset     | Callers | Before p50 (ms) | After p50 (ms) | Before p95 (ms) | After p95 (ms) | Before p99 (ms) | After p99 (ms) | Throughput before → after | Errors before → after | Limitation                                                      |
| ----------------- | ----------- | ------: | --------------: | -------------: | --------------: | -------------: | --------------: | -------------: | ------------------------: | --------------------- | --------------------------------------------------------------- |
| Financial report  | Medium      |       5 |          119.63 |          37.40 |          157.82 |          52.11 |          179.36 |          58.62 |            40.01 → 127.70 | 0% → 0%               | Dated service call                                              |
| Patient flow      | Medium      |       5 |          435.84 |         485.31 |          575.80 |         600.19 |          616.61 |         643.96 |             10.73 → 10.15 | 0% → 0%               | Additional cardinality preflight                                |
| Audit lookup      | Medium      |       5 |            2.18 |           2.06 |            4.05 |           3.82 |            6.36 |           6.75 |         2048.85 → 2151.17 | 0% → 0%               | Unchanged control                                               |
| Browser workflows | Unavailable |       — |               — |              — |               — |              — |               — |              — |                         — | —                     | Comparable timing, requests, transfers and JS bytes unavailable |

See [sanitized benchmark results](03-baseline-benchmarks.md), [database plans and pools](11-database-performance-and-indexing.md), [frontend changes](12-frontend-performance-optimization.md) and [capacity procedure](13-load-testing-and-capacity.md).

## N–Q. Failures, engineering gates, Docker and independent review

See [failure drills](14-failure-and-recovery-testing.md), [engineering verification](17-verification-report.md), [Docker](15-docker-and-operational-integration.md), [migration and recovery](18-migration-and-rollback.md) and [independent review](19-independent-performance-and-security-review.md).

## R. Remaining production decisions

The evidence covers the implemented paths on isolated infrastructure. Matched cold-browser measurements, sustained mixed-workload capacity, deliberate PostgreSQL pool exhaustion, an actual SMTP 4xx response, and a live forced kill during active BullMQ processing remain unmeasured. The integration suites exercise refused SMTP connections and durable abandoned-claim recovery. Size pools, Redis memory and worker replicas from sustained representative load. Confirm report and alert behavior with clinic staff. Phase 9 retention and acceptance remain clinic decisions. Safaricom use requires separate authorization. Production topology, deployment, monitoring and release acceptance remain later phases.

## S. Git handoff

The groups below list every modified or added file. There are no deletions. No Git history or staging was changed.

### Backend runtime, dependencies and data

```sh
git add -- \
  apps/api/package.json \
  apps/api/prisma/migrations/20261206100000_auth_email_outbox/migration.sql \
  apps/api/prisma/migrations/20261206110000_mpesa_reconciliation_schedule/migration.sql \
  apps/api/prisma/migrations/20261206120000_phase10_visit_arrival_index/migration.sql \
  apps/api/prisma/schema.prisma \
  apps/api/src/app.module.ts \
  apps/api/src/auth/account-email-outbox.ts \
  apps/api/src/auth/account-email.module.ts \
  apps/api/src/auth/account-email.service.ts \
  apps/api/src/auth/auth.controller.ts \
  apps/api/src/auth/auth.module.ts \
  apps/api/src/auth/auth.service.ts \
  apps/api/src/employees/employees.service.ts \
  apps/api/src/jobs/background-worker.ts \
  apps/api/src/jobs/job-queue.ts \
  apps/api/src/jobs/status.ts \
  apps/api/src/main.ts \
  apps/api/src/mpesa/mpesa.module.ts \
  apps/api/src/prisma/prisma.service.ts \
  apps/api/src/redis/distributed-throttler.ts \
  apps/api/src/redis/rate-limit.module.ts \
  apps/api/src/redis/redis-config.ts \
  apps/api/src/reports/operational-reports.service.ts \
  apps/api/src/worker.ts \
  pnpm-lock.yaml
```

### Frontend behavior

```sh
git add -- \
  apps/web/src/app/reception-alerts.tsx \
  apps/web/src/features/consultation/registration.tsx \
  apps/web/src/features/employees/employees.tsx \
  apps/web/src/lib/visible-poll.ts
```

### Verification and benchmarks

```sh
git add -- \
  apps/api/scripts/daraja-browser-fixture.cjs \
  apps/api/scripts/performance/http-benchmark.cjs \
  apps/api/scripts/performance/report-benchmark.cjs \
  apps/api/scripts/performance/seed.sql \
  apps/api/scripts/verify-auth-browser.cjs \
  apps/api/scripts/verify-clinical-browser.cjs \
  apps/api/scripts/verify-distributed-limits.cjs \
  apps/api/scripts/verify-reconciliation-browser.cjs \
  apps/api/test/auth-email.integration.cjs \
  apps/api/test/financial.integrity.integration.cjs \
  apps/api/test/mpesa-background.integration.cjs \
  apps/api/test/operations.test.cjs
```

### Local operations

```sh
git add -- \
  .env.example \
  compose.host.yaml \
  compose.mail.yaml \
  compose.yaml
```

### Documentation

```sh
git add -- \
  README.md \
  docs/implementation/IMPLEMENTATION_ROADMAP.md \
  docs/implementation/phase-10-performance-and-background-jobs/01-baseline.md \
  docs/implementation/phase-10-performance-and-background-jobs/02-performance-and-scalability-audit.md \
  docs/implementation/phase-10-performance-and-background-jobs/03-baseline-benchmarks.md \
  docs/implementation/phase-10-performance-and-background-jobs/04-redis-infrastructure.md \
  docs/implementation/phase-10-performance-and-background-jobs/05-distributed-rate-limiting.md \
  docs/implementation/phase-10-performance-and-background-jobs/06-bullmq-and-worker-architecture.md \
  docs/implementation/phase-10-performance-and-background-jobs/07-durable-job-delivery-and-idempotency.md \
  docs/implementation/phase-10-performance-and-background-jobs/08-background-email-delivery.md \
  docs/implementation/phase-10-performance-and-background-jobs/09-automatic-mpesa-reconciliation.md \
  docs/implementation/phase-10-performance-and-background-jobs/10-scheduled-maintenance.md \
  docs/implementation/phase-10-performance-and-background-jobs/11-database-performance-and-indexing.md \
  docs/implementation/phase-10-performance-and-background-jobs/12-frontend-performance-optimization.md \
  docs/implementation/phase-10-performance-and-background-jobs/13-load-testing-and-capacity.md \
  docs/implementation/phase-10-performance-and-background-jobs/14-failure-and-recovery-testing.md \
  docs/implementation/phase-10-performance-and-background-jobs/15-docker-and-operational-integration.md \
  docs/implementation/phase-10-performance-and-background-jobs/16-implementation-report.md \
  docs/implementation/phase-10-performance-and-background-jobs/17-verification-report.md \
  docs/implementation/phase-10-performance-and-background-jobs/18-migration-and-rollback.md \
  docs/implementation/phase-10-performance-and-background-jobs/19-independent-performance-and-security-review.md \
  docs/implementation/phase-10-performance-and-background-jobs/PHASE_10_COMPLETION_REPORT.md
```

## T. Verdict

`PHASE_10_LOCAL_COMPLETE`

Both browser targets passed 50 milestones, both PostgreSQL/Mailpit suites passed 29 tests, and live authorization passed 276 checks. The disposable Docker runtime passed Redis startup and recovery, AOF persistence, worker schedule update and graceful stop, and PostgreSQL readiness recovery. Phase 9 hosted validation passed on its submitted revision. Phase 10 remains in the local worktree.
