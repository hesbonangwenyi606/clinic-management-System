# Load testing and capacity

The repository harness uses pinned Node.js and the existing Prisma client. It avoids a runtime benchmark dependency and includes report-service logic and JSON serialization. It records attempts, errors, percentiles, throughput, byte counts, event-loop p99, Node process CPU and peak resident memory, and sampled database connections. Results contain aggregates and synthetic response signatures only. Profiles and source versions are in [the benchmark results](03-baseline-benchmarks.md).

## Repeat on an isolated database

Start a disposable PostgreSQL server on loopback. Use the project migrations, an empty database ending in `_test`, and separate connection strings for psql and Prisma. The psql URL must omit Prisma-only query options such as `schema` and `connection_limit`. The seeder refuses a nonempty user table or a database whose name lacks the required suffix.

```bash
export CMS_TEST_DATABASE=true
psql "$BENCH_PSQL_URL" -Atc 'SELECT current_database()'
pnpm db:deploy
psql "$BENCH_PSQL_URL" -v patients=10000 -v visits=50000 -v audits=100000 -v stocks=2500 \
  -f apps/api/scripts/performance/seed.sql
CMS_BENCH_CONCURRENCY=5 CMS_BENCH_SECONDS=5 \
  pnpm --filter @cms/api exec node --require tsx/cjs scripts/performance/report-benchmark.cjs
```

Set `DATABASE_URL` to the verified disposable target before the commands above. The small profile uses 1,000 patients, 5,000 visits, 10,000 audit entries and 250 stock items. Use a fresh empty database for a different profile. The runner allows 1–25 parallel calls and one to 30 seconds per scenario. Start with low concurrency on shared hosts. For a baseline comparison, run from the Phase 9 service source against the same fixture with the Phase 10 arrival index absent. The runner can load a local comparison source with `CMS_BENCH_REPORT_SOURCE`. Use the same Node version, Prisma options, dataset and sample window for both measurements.

## Staged HTTP checks

Start the compiled API in test mode against that same verified loopback database with M-Pesa disabled. Use an authorized session from a separate synthetic account and set `CMS_BENCH_SESSION_COOKIE` in the process environment. The cookie value includes the `cms_session=` prefix. Use a clinician or other permitted account for clinical scenarios, and an authorized reviewer for audit and export. For chart and export provide an appropriate synthetic UUID through `CMS_BENCH_RECORD_ID`. Keep the authorization and throttle configuration consistent between comparison runs.

```bash
export CMS_TEST_DATABASE=true NODE_ENV=test MPESA_ENVIRONMENT=disabled
CMS_BENCH_API_ORIGIN=http://127.0.0.1:3001 \
CMS_BENCH_HTTP_SCENARIO=directory CMS_BENCH_HTTP_STAGES=5,10,25 CMS_BENCH_SECONDS=5 \
  node apps/api/scripts/performance/http-benchmark.cjs
```

Scenarios are `session`, `directory`, `search`, `visits`, `chart`, `laboratory`, `pharmacy`, `beds`, `financial`, `flow`, `audit` and `export`. Each stage uses staggered callers with one outstanding request per caller. The runner records rates for successes, expected 429 responses and unexpected errors. It reports separate latency distributions for all attempts and successful responses so throttling does not masquerade as increased read capacity. Response bytes are measured after decoding, and only aggregate output is retained. The same network tracker persists across stages within its rate-limit window. Use a fresh synthetic environment or allow that window to expire between comparable runs. Chart and export reads create their normal required audit events.

## Interpretation

Under the sampled load, the dated financial operation was below the two-second investigation target in both runs and used materially less Node CPU after the SQL work changed. The flow preflight adds safety at a small measured interactive cost. The measured audit lookup is an unchanged control. Use a dedicated isolated test host to measure sustained mixed clinical, financial and queue workloads before assigning a production concurrency limit. Browser request counts, actual transferred bytes and hosted capacity are outside this service benchmark. No higher-concurrency measurements are reported.

## HTTP harness smoke

The compiled host API served an authenticated directory smoke on a separate disposable PostgreSQL database. An account and patient were created for this run. All 32 measured requests succeeded. These short stages validate the runner and route with minimal synthetic data.

| Callers | Attempts | Success p50 (ms) | Success p95 (ms) | Success p99 (ms) | Attempts/s | Decoded success bytes |
| ------: | -------: | ---------------: | ---------------: | ---------------: | ---------: | --------------------: |
|       1 |        4 |            25.99 |           168.09 |           168.09 |       2.00 |                 1,084 |
|       2 |        8 |            25.97 |            45.21 |            45.21 |       3.55 |                 2,168 |
|       5 |       20 |            37.15 |            98.92 |           126.56 |       8.25 |                 5,420 |

The stages used two seconds of requests each, and elapsed sampling windows were 2.00, 2.25 and 2.43 seconds respectively. Rate limits and unexpected errors were zero. Baseline HTTP timings and resource metrics for this smoke are unavailable.
