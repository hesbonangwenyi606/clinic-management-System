# Mixed workload and capacity verification

## Scope and repeatability

The existing local benchmark launcher uses disposable loopback PostgreSQL 16.16, Redis 8.4.4 and Mailpit 1.34.1. It verifies a random empty `_test` database before historical migration and synthetic seeding. The [medium dataset](16-load-testing-architecture-and-datasets.md) starts with 10,000 patients, 50,000 visits, 100,000 audit events, 25,000 care entries, 16,667 prescriptions, 25,000 invoices and 12,500 payments. The workload drives the compiled API directly. It excludes browser rendering, TLS, public provider calls, login enrollment and live clinic activity.

Each team uses five separate employee accounts with preissued signed sessions. The normal guards, session renewal, trusted origin, current database roles and Redis rate limits apply. Reception searches, registers and opens a visit. A clinician reads beds and charts, documents care and orders a test and medication. Laboratory staff finalize orders, pharmacy dispenses and adjusts stock, and a cashier with the additional accountant role records payments and generates reports. Unique identifiers link writes and handoffs. Requests inside one activity run sequentially with 3.5–6.5 seconds between cycles. These are synthetic roles and scheduling assumptions, not staffing requirements.

The first smoke and normal runs issued one durable reset email and one simulated pending checkout each. The follow-up harness rotates recipients, schedules another pair roughly every two minutes when duration permits and samples pending database work. A worker-only test preload answers the two expected Daraja requests in memory and rejects other fetch targets. API payment providers remain disabled. Mailpit is local. The restart option stops only the dedicated worker during active HTTP traffic, queues work during the interruption and starts a replacement after 12 seconds. Its process observations cover the replacement worker. The separate [held-query recovery test](27-final-verification-register.md) covers abrupt interruption during reconciliation.

```bash
pnpm exec turbo run build --filter=@cms/api
# Run one stage at a time on an approved isolated Linux host with pinned fixtures.
CMS_BENCH_HTTP_STAGES=5 CMS_BENCH_SECONDS=120 bash infrastructure/performance/run-local-benchmarks.sh medium mixed
CMS_BENCH_RESTART=true CMS_BENCH_HTTP_STAGES=5 CMS_BENCH_SECONDS=120 bash infrastructure/performance/run-local-benchmarks.sh medium mixed
CMS_BENCH_HTTP_STAGES=10 CMS_BENCH_SECONDS=600 bash infrastructure/performance/run-local-benchmarks.sh medium mixed
CMS_BENCH_HTTP_STAGES=25 CMS_BENCH_SECONDS=600 bash infrastructure/performance/run-local-benchmarks.sh medium mixed
CMS_BENCH_HTTP_STAGES=50 CMS_BENCH_SECONDS=600 bash infrastructure/performance/run-local-benchmarks.sh medium mixed
# Only after the normal level is stable on that host
CMS_BENCH_HTTP_STAGES=10 CMS_BENCH_SECONDS=1800 bash infrastructure/performance/run-local-benchmarks.sh medium mixed
```

## Results

Local aggregate evidence is under `/tmp/c14a/` using the run names below. Time includes completion and final think time. Each completed stage expects a validation rejection and a denied stock write, shown separately. Rates count successful responses only. An unexpected error, missing audit or invariant failure fails the stage. Check resource headroom and results before advancing. Stop conditions include five unexpected errors, less than 1,500,000 KiB available memory or less than 4 GiB available disk.

| Run           | Seconds elapsed | Attempts | Success | 400 | 403 | Serialization conflicts |  429 | Unexpected | Success/s | Matched audits | Captured email | Simulated receipts |
| ------------- | --------------: | -------: | ------: | --: | --: | ----------------------: | ---: | ---------: | --------: | -------------: | -------------: | -----------------: |
| mixed-5-120   |           124.8 |      360 |     358 |   1 |   1 |                       0 |    0 |          0 |      2.87 |            239 |              1 |                  1 |
| mixed-10-600  |           605.8 |     3694 |    3691 |   1 |   1 |                       1 |    0 |          0 |      6.09 |           2517 |              1 |                  1 |
| restart-smoke |           126.3 |      369 |     367 |   1 |   1 |                       0 |    0 |          0 |      2.91 |            246 |              1 |                  1 |
| mixed-25-600  |           605.5 |     9321 |    8430 |   1 |   1 |                       3 |  886 |          0 |     13.92 |           6350 |              5 |                  5 |
| mixed-50-600  |           605.8 |    13052 |    9042 |   1 |   1 |                       5 | 4003 |          0 |     14.93 |           6448 |              5 |                  5 |
| mixed-10-1800 |          1805.2 |    11217 |   11214 |   1 |   1 |                       1 |    0 |          0 |      6.21 |           7662 |             15 |                 15 |

### HTTP operation counts and p95

Each cell gives successes / p95 milliseconds over all attempts for that operation. Negative probes have no successful responses. Small sample percentiles, particularly reset and report calls, can equal the maximum.

| Operation | mixed-5-120 | mixed-10-600 | restart-smoke | mixed-25-600 | mixed-50-600 | mixed-10-1800 |
| --------- | ----------: | -----------: | ------------: | -----------: | -----------: | ------------: |
| adjust    |    21 / 110 |     227 / 71 |       21 / 33 |     574 / 81 |     577 / 53 |      692 / 68 |
| beds      |     23 / 50 |     239 / 50 |       25 / 17 |     593 / 14 |     590 / 13 |      702 / 15 |
| billing   |    12 / 133 |    114 / 103 |       12 / 32 |     118 / 20 |     159 / 27 |      352 / 28 |
| chart     |    22 / 107 |     230 / 81 |      22 / 145 |     579 / 79 |     587 / 56 |      695 / 70 |
| denied    |     0 / 391 |      0 / 171 |       0 / 104 |       0 / 56 |       0 / 39 |        0 / 49 |
| dispense  |    21 / 141 |    227 / 109 |       21 / 35 |     574 / 73 |     576 / 55 |      692 / 72 |
| email     |      1 / 86 |       1 / 58 |        1 / 12 |       5 / 84 |       5 / 67 |       15 / 85 |
| financial |     6 / 121 |     57 / 141 |        6 / 68 |     145 / 47 |     298 / 61 |      175 / 47 |
| flow      |    6 / 1368 |    58 / 1376 |       7 / 327 |    148 / 554 |    302 / 142 |     177 / 250 |
| invalid   |     0 / 184 |       0 / 62 |        0 / 15 |       0 / 10 |       0 / 11 |        0 / 13 |
| invoice   |     22 / 60 |     227 / 98 |      23 / 141 |     573 / 78 |     587 / 56 |      696 / 70 |
| labs      |     25 / 62 |    238 / 105 |       23 / 62 |     239 / 63 |     321 / 47 |      713 / 85 |
| note      |     22 / 86 |     230 / 73 |      22 / 121 |     579 / 78 |     587 / 61 |      695 / 64 |
| order     |     22 / 59 |     230 / 57 |       22 / 73 |     578 / 78 |     587 / 63 |      695 / 62 |
| payment   |     22 / 57 |     227 / 99 |       23 / 40 |     573 / 82 |     587 / 55 |      696 / 66 |
| pharmacy  |    24 / 232 |    235 / 166 |      23 / 118 |     243 / 72 |     320 / 55 |      711 / 94 |
| register  |    22 / 128 |    232 / 106 |       24 / 32 |     589 / 70 |     598 / 31 |      707 / 68 |
| result    |     21 / 47 |     225 / 81 |       22 / 35 |     563 / 75 |     577 / 57 |      692 / 65 |
| rx        |     22 / 47 |     230 / 72 |       22 / 36 |     579 / 75 |     587 / 59 |      695 / 64 |
| search    |    22 / 277 |    232 / 191 |       24 / 76 |     589 / 69 |     599 / 59 |      707 / 73 |
| visit     |    22 / 111 |     232 / 87 |       24 / 35 |     589 / 82 |     598 / 75 |      707 / 81 |

### Sampled resources

| Run           | Process | CPU seconds | Peak RSS MiB | Loop p99 ms | Max transaction entry ms |
| ------------- | ------- | ----------: | -----------: | ----------: | -----------------------: |
| mixed-5-120   | api     |       13.41 |        167.9 |       14.79 |                    30.79 |
| mixed-5-120   | worker  |        5.44 |        158.8 |       11.67 |                    87.28 |
| mixed-10-600  | api     |       72.38 |        286.3 |       14.88 |                   206.79 |
| mixed-10-600  | worker  |       10.45 |        159.4 |       11.33 |                     9.77 |
| restart-smoke | api     |        6.21 |        165.8 |       10.85 |                     3.55 |
| restart-smoke | worker  |        2.01 |        158.9 |       10.49 |                     1.17 |
| mixed-25-600  | api     |       62.53 |        289.9 |       11.39 |                    14.26 |
| mixed-25-600  | worker  |        5.39 |        160.6 |       11.20 |                    16.86 |
| mixed-50-600  | api     |       82.44 |        325.7 |       12.62 |                    27.00 |
| mixed-50-600  | worker  |        5.79 |        160.5 |       11.21 |                     0.86 |
| mixed-10-1800 | api     |       90.98 |        293.2 |       11.31 |                     8.01 |
| mixed-10-1800 | worker  |       14.60 |        159.2 |       11.26 |                     2.13 |

| Run           | Samples | PG connections | Lock waiters | Redis MiB | Waiting / active / failed | Oldest waiting ms | Pending DB ms | DB growth MiB | WAL MiB | Probe wall ms |
| ------------- | ------: | -------------: | -----------: | --------: | ------------------------- | ----------------: | ------------: | ------------: | ------: | ------------: |
| mixed-5-120   |      61 |             11 |            0 |      2.69 | 0 / 0 / 0                 |                 0 |             — |          0.87 |    1.51 |           559 |
| mixed-10-600  |     300 |             17 |            0 |      2.98 | 0 / 1 / 0                 |                 0 |             — |          8.57 |   29.25 |          2701 |
| restart-smoke |      61 |              9 |            0 |      2.67 | 0 / 1 / 0                 |                 0 |         11637 |          0.77 |    1.28 |           252 |
| mixed-25-600  |     301 |             18 |            0 |      2.97 | 0 / 1 / 0                 |                 0 |          4176 |         11.94 |   38.91 |          1200 |
| mixed-50-600  |     301 |             17 |            0 |      2.99 | 0 / 1 / 0                 |                 0 |          4109 |         14.26 |   44.77 |          1216 |
| mixed-10-1800 |     899 |             15 |            0 |      3.26 | 1 / 2 / 0                 |             15039 |          3031 |         25.59 |  101.72 |          3899 |

The API and worker use one-second process sampling including startup. Transaction entry includes scheduling, connection acquisition and BEGIN for interactive transactions. It is an upper bound, not an isolated pool wait. Database and queue maxima are sampled every two seconds. Short jobs and lock waits can fall between samples. PostgreSQL includes sampler connections. Observer time totals the asynchronous probe durations. It does not measure the complete monitoring stack's CPU impact. Database growth uses the largest sampled database size minus initial size. WAL uses the change in the dedicated cluster's write position.

Checks match server request IDs, employee IDs and actions to required audits, compare stock balances to successful dispensing and adjustment, check denied mutation absence, validate cash counts and duplicate references, and require one local posting and confirmation audit per simulated receipt. No negative stock, duplicate active bed or active admission on a closed visit was allowed. The bed workload reads occupancy. Contending admission writes are covered separately by the integration tests. These checks do not prove universal authorization or exactly-once external email delivery.

The [earlier throttling](17-performance-and-capacity-results.md) was attributed to reviewer reuse. The installed ThrottlerGuard actually tracks normalized request IP. The [rate-limit module](../../../apps/api/src/redis/rate-limit.module.ts) combines it with controller, handler and limiter name. Ten lanes at five-second intervals offer about 120 flow requests/minute against 100 per minute per route and address. Staff accounts on the same network still share that budget. A realistic report cadence changes the offered load. Validate NAT and proxy behavior on the target without raising limits.

## Capacity decision

**Ten simultaneous staff** was the highest tested mix with a complete scheduling window, no throttling, zero unexpected failures and successful integrity checks. The ten-minute run had one lab-result serialization conflict. The thirty-minute soak completed 11,214 successful requests out of 11,217, including 177 flow reports with a 250 ms p95. It recorded one expected validation failure, one permission denial and one serialization conflict. The queue peaked at one waiting and two active jobs. No failed jobs were observed. The age uses the job's timestamp, which can include scheduled delay. Fifteen captured emails, fifteen distinct simulated receipts and 7,662 matched request audits passed verification. The restart drill queued work during downtime, observed pending database age up to 11.64 seconds and settled a single receipt with one confirmation audit.

At 25 users, shared list traffic received 886 rate limits (356 laboratory, 357 pharmacy, 173 billing). At 50 users there were 4,003 rate limits (878 laboratory, 871 pharmacy, 434 billing, 601 bed reads, 609 searches, 610 registrations). The three lists use the same operations directory handler. Additional role identities alone do not eliminate this shared-address constraint. Requests rejected early reduce downstream work, so lower p95 during these runs cannot establish better capacity. Preserve the protection. Measure actual clinic network address sharing, UI refresh cadence and workflow demand before making a security-reviewed policy decision. No limiter change was made.

The initial shared Linux host had eight logical CPUs, 15 GiB RAM, about 3 GiB available, 22 GiB swap and 8.4 GiB free on the Docker filesystem. Docker required approved access. Docker Hub returned the registry authentication challenge and resolved the pinned digest. Disk reached 99% utilization after building the local images. The five- and ten-user runs overlapped other isolated checks including image and browser work. Busy, peak and soak ran sequentially after the builds. The filesystem had about 4.8 GiB free between the last stages. No shared Docker resources were pruned. All proposed durations completed. The measured ceiling applies only to this mix. A witnessed comparison of the two host sizes with HTTPS, monitoring, backup and sustained writes on the same database remains open.
