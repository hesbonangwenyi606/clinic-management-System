# Performance and capacity results

The medium fixture ran on loopback HTTP to a compiled API with one synthetic staff identity. Each stage scheduled requests for three seconds and allowed in-flight work to finish. The service measurements include Prisma and JSON serialization. Neither layer includes production HTTPS or browser work. PostgreSQL was limited to 1.5 CPU, 448 MiB PostgreSQL container memory, 64 MiB shared buffers and 40 database connections. Other host work overlapped, so these are diagnostic measurements.

| HTTP scenario   | Clients | Elapsed s |  p50 ms |  p90 ms |  p95 ms |  p99 ms |  Max ms | Attempts/s | Success | 429 | Other errors | Mean successful bytes |
| --------------- | ------: | --------: | ------: | ------: | ------: | ------: | ------: | ---------: | ------: | --: | -----------: | --------------------: |
| clinic-read-mix |       5 |       3.4 |   78.36 |  163.47 |  212.37 |  352.21 |  352.21 |       8.82 |      30 |   0 |            0 |                  8763 |
| clinic-read-mix |      10 |      4.08 |   144.5 |  529.81 |  1772.1 | 1945.34 | 1945.34 |      12.51 |      51 |   0 |            0 |                147226 |
| directory       |       5 |       3.5 |   19.65 |   29.27 |   63.01 |   80.52 |   80.52 |       8.86 |      31 |   0 |            0 |                  5799 |
| directory       |      10 |       3.5 |   52.02 |  103.81 |  111.48 |  183.02 |  183.02 |      17.43 |      42 |  19 |            0 |                  5799 |
| visits          |       5 |       3.5 |   57.95 |  102.41 |  143.96 |  192.01 |  192.01 |       8.86 |      31 |   0 |            0 |                  8208 |
| visits          |      10 |      3.42 |   88.64 |  529.44 |  542.96 |  626.45 |  626.45 |      16.08 |      55 |   0 |            0 |                  8208 |
| chart           |       5 |       3.4 |   86.26 |  141.56 |  155.23 |  179.95 |  179.95 |       8.83 |      30 |   0 |            0 |                   925 |
| chart           |      10 |      3.46 |  155.91 |  216.29 |  239.15 |  320.11 |  320.11 |      17.35 |      60 |   0 |            0 |                   925 |
| laboratory      |       5 |       3.4 |    8.45 |    24.5 |   56.14 |   89.96 |   89.96 |       8.83 |      30 |   0 |            0 |                     2 |
| laboratory      |      10 |      3.45 |    9.03 |    13.7 |   15.84 |    37.9 |    37.9 |       17.4 |      49 |  11 |            0 |                     2 |
| beds            |       5 |       3.4 |     8.1 |   11.92 |    19.1 |   28.34 |   28.34 |       8.83 |      30 |   0 |            0 |                     2 |
| beds            |      10 |       3.5 |    6.55 |    7.91 |    8.29 |   12.35 |   12.35 |      17.43 |      59 |   2 |            0 |                     2 |
| financial       |       5 |       3.5 |   57.73 |   74.26 |  100.25 |  139.26 |  139.26 |       8.86 |      31 |   0 |            0 |                 75282 |
| financial       |      10 |      3.45 |   58.57 |   73.82 |   81.77 |   85.24 |   85.24 |      17.41 |      60 |   0 |            0 |                 75282 |
| flow            |       5 |      3.27 | 1408.96 | 1529.44 | 1610.51 | 1610.51 | 1610.51 |       3.67 |      12 |   0 |            0 |               1350252 |
| flow            |      10 |      5.65 | 3402.05 | 3971.05 | 4127.28 | 4127.28 | 4127.28 |       2.12 |      12 |   0 |            0 |               1350252 |
| audit           |       5 |       3.4 |   41.31 |  107.53 |  219.33 |  256.56 |  256.56 |       8.81 |      30 |   0 |            0 |                 24563 |
| audit           |      10 |      3.45 |   29.27 |   39.94 |   51.22 |   75.55 |   75.55 |      17.39 |      60 |   0 |            0 |                 24563 |

The percentiles above include every response. The JSON summary preserves successful-attempt percentiles separately. Search and pharmacy were throttled during warmup and have no standalone sample in this run. The earlier medium run returned eight unexpected patient-flow errors at concurrency 10, with p95 near the five-second client timeout. The later run sustained all 81 mixed workload requests across the two three-second stages and all 90 audit requests. Patient flow reached 4.13 seconds p95 at concurrency 10, above the provisional 2-second objective. The results do not establish a sustainable operating limit.

| Service workflow    | Phase 10 p95 ms | Phase 14 p95 ms | Current attempts/s | Current peak DB connections |
| ------------------- | --------------: | --------------: | -----------------: | --------------------------: |
| financial report    |           52.11 |          428.54 |              16.19 |                           6 |
| patient flow report |          600.19 |          3034.2 |               1.77 |                           7 |
| audit lookup        |            3.82 |           62.88 |             186.57 |                           7 |

The service layers are comparable in operation and response shape. Phase 10 used a different resource envelope and an uncapped database container relative to this fixture. Financial and flow output signatures matched. The measured flow payload averages about 1.35 MB, so profile the bounded count query, nested hydration and serialization independently before changing schema, payload or limits.

See [sanitized JSON](performance-summary.json) and the [Phase 10 conditions](../phase-10-performance-and-background-jobs/03-baseline-benchmarks.md).

## Paced small read smoke

The updated fixture completed a 120-second scheduling window at five concurrent clients and a five-second pacing period. The observed run lasted 124.01 seconds, completed all 120 attempts at 0.97 requests per second and recorded zero HTTP 429 or unexpected errors. Mixed-operation p50 was 46.74 ms, p90 485.10 ms, p95 833.44 ms, p99 1.35 s and max 1.41 s. Every included operation succeeded, including 11 searches and 12 pharmacy requests. This establishes the executed pacing level for that small read workload. It leaves sustainable throughput, mixed writes and a fully active production-like stack unmeasured.

## Paced medium patient-flow follow-up

`CMS_BENCH_HTTP_STAGES=5,10 CMS_BENCH_SECONDS=120 CMS_BENCH_HTTP_PERIOD_MS=5000 bash infrastructure/performance/run-local-benchmarks.sh medium flow` used 10,000 synthetic patients and 50,000 visits. Each stage lasted 125 seconds including in-flight completion. Local integration tests and image building overlapped with parts of the run.

| Clients | Attempts | Success | HTTP 429 | Other errors | Successful p95 | Successful p99 |
| ------: | -------: | ------: | -------: | -----------: | -------------: | -------------: |
|       5 |      121 |     121 |        0 |            0 |        1.950 s |        2.136 s |
|      10 |      241 |     120 |      121 |            0 |        1.550 s |        2.043 s |

Both stages returned about 1.35 MB per successful response. Five clients met the provisional two-second p95 objective for this pacing. At ten clients the shared loopback address reached the route limit on half the attempts. The [limiter](../../../apps/api/src/redis/rate-limit.module.ts) uses the network tracker for this route. Account reuse alone does not explain the 429s. See the [matched rerun](31-patient-flow-performance-remediation.md) and [mixed workload](32-mixed-workload-and-capacity-verification.md). The latency for accepted requests at that stage cannot establish the capacity of ten independently authenticated clients.
