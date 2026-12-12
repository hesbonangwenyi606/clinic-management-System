# Local synthetic performance checks

Build the API with `pnpm exec turbo run build --filter=@cms/api`. The runner needs the pinned PostgreSQL fixture image available locally, Docker over a Unix socket, PostgreSQL client tools and repository-pinned Node and pnpm. It creates a disposable database ending in `_test`, confirms its name before migrating, and exports aggregate JSON Lines to stdout. Application, database and HTTP diagnostics go to stderr on error through sanitized messages.

```bash
bash infrastructure/performance/run-local-benchmarks.sh medium
bash infrastructure/performance/run-local-benchmarks.sh medium search
bash infrastructure/performance/run-local-benchmarks.sh medium plans
CMS_BENCH_HTTP_STAGES=5 CMS_BENCH_SECONDS=120 CMS_BENCH_HTTP_PERIOD_MS=5000 \
  bash infrastructure/performance/run-local-benchmarks.sh small clinic-read-mix
```

Use a named scenario to start a fresh rate-limit window. The default full run intentionally shares the API's limiter state. It reports HTTP 429 separately and returns a failure if a stage receives no successful responses or has unexpected errors. The HTTP runner accepts 1–50 concurrent clients, up to five increasing stages, a 2–120 second duration and a 500–10,000 ms pacing period. Each profile uses a synthetic reviewer session with provider calls disabled.

The `plans` profile prints PostgreSQL execution plans for the bounded flow preflight and the filtered audit projection. Other profiles cover direct service and loopback HTTP reads. A short probe measures latency on this fixture. Establishing sustained capacity requires mixed writes, separate identities, worker and infrastructure telemetry, and approved targets for any non-local checks. See the [Phase 14 dataset report](../../docs/implementation/phase-14-comprehensive-verification/16-load-testing-architecture-and-datasets.md).
