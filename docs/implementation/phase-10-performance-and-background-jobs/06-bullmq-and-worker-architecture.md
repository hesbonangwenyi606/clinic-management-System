# BullMQ and worker architecture

Run the compiled worker with `pnpm --filter @cms/api start:worker` or `node dist/worker.js` in the API image. Its Nest application context shares the mail and payment domain services and opens no HTTP listener. Compose builds the worker from the normal API target. Each process has its own database connection budget.

The `scheduled-work` queue uses the `<namespace>:jobs` prefix. Two schedules register idempotently and are checked every five seconds, including after temporary producer failure. All replicas in a namespace must use the same schedule values.

| Setting                       |   Default |           Bounds |
| ----------------------------- | --------: | ---------------: |
| `CMS_WORKER_CONCURRENCY`      |         2 |              1–8 |
| `CMS_EMAIL_SWEEP_MS`          |  2,000 ms |  1,000–60,000 ms |
| `CMS_PAYMENT_SWEEP_MS`        | 15,000 ms | 5,000–120,000 ms |
| `CMS_WORKER_DB_POOL_SIZE`     |         4 |             1–32 |
| `CMS_DB_POOL_TIMEOUT_SECONDS` |         5 |             1–30 |

Both scheduled jobs carry empty payloads. BullMQ allows three attempts per scheduled job with exponential backoff starting at two seconds. Completed and failed records each have a 200-job cap plus age limits of one and 24 hours respectively. PostgreSQL stores per-item eligibility and outcomes. One job can revisit surviving work after a stalled attempt or queue restart. The email and payment reports describe the guarded transitions for each domain.

A worker correlation ID identifies a scheduled execution. Logs contain event categories and correlation IDs. Use `pnpm --filter @cms/api jobs:status` or run `node dist/jobs/status.js` in the worker container to inspect aggregate counts and known workers. Worker count indicates Redis clients and does not certify progress, apply clinic retention requirements, or establish delivery.

Worker shutdown cancels the registration timer, stops taking jobs, and waits for active work before closing connections. The worker uses an 80-second drain window and Compose allows 90 seconds before forcible termination. After forcible termination, PostgreSQL claims and BullMQ's stalled-job handling govern subsequent processing.
