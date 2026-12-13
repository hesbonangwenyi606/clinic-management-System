# Patient-flow performance remediation

On the medium fixture, five and ten paced clients met the provisional two-second HTTP p95 objective. These short windows isolate one read path. See [role-separated load](32-mixed-workload-and-capacity-verification.md) for capacity evidence.

## Method and result

Apply the timing changes in `apps/api/scripts/performance/report-benchmark.cjs` on both sides of the service change. Use the service from `9fc1760` first, then the revised service. Rebuild the compiled API each time. The launcher uses PostgreSQL 16.16 on loopback with 1.5 CPUs, 448 MiB memory, 64 MiB shared buffers, 40 connections and eight API pool slots. Both fresh fixtures used the [medium cardinalities](16-load-testing-architecture-and-datasets.md), 10–16 January 2025 Nairobi time, Node 24.19.0 and the same pacing. Raw aggregate output is in `/tmp/c14a/{before,after}` on the verification host.

```bash
pnpm exec turbo run build --filter=@cms/api
CMS_BENCH_HTTP_PERIOD_MS=5000 CMS_BENCH_SECONDS=15 \
  bash infrastructure/performance/run-local-benchmarks.sh medium flow
```

| Measurement                                                   |   Before |  After |
| ------------------------------------------------------------- | -------: | -----: |
| Warm checkout, scheduling and BEGIN (ms)                      |     2.04 |   1.13 |
| Bounded count preflight (ms)                                  |    64.85 |  23.12 |
| Load and hydrate relations (ms)                               | 1,165.11 | 131.01 |
| JSON serialization (ms)                                       |   103.37 |  19.13 |
| Engine query events including transaction control             |       11 |      7 |
| Sum of engine event durations (ms)                            |      183 |    104 |
| Five concurrent service clients, five-second window, p95 (ms) | 2,768.51 | 566.70 |
| Service requests/s                                            |     2.39 |  13.92 |
| Service CPU ms per completion                                 |      780 |    129 |
| Service process peak RSS (MiB)                                |      392 |    436 |
| Service event loop p99 (ms)                                   |   233.57 |  93.78 |
| HTTP p95 successful, five clients (ms)                        |   874.77 | 227.19 |
| HTTP p95 successful, ten clients (ms)                         | 1,033.92 | 222.50 |

Engine duration overlaps application timings. The stage values are one warmed request each. The host was shared and the baseline overlapped image scanning. Even unrelated financial and audit measurements varied, so the observed speedup cannot all be attributed to code. Service RSS increased during the higher-throughput run. Service runs completed 16 and 72 flow requests with zero errors and six observed connections each. Staggered HTTP lanes shared one reviewer and completed 15/15 and 31/31 before, 15/15 and 30/30 after, without 429 or unexpected errors. The [older 1.61/4.13 second probes](17-performance-and-capacity-results.md) used shorter, more aggressive windows.

## Correctness

The preflight alone did not explain the baseline. Within the same repeatable-read transaction the service now reuses the parameterized visit filter, joins only projected patient and creator fields, then loads workflow and care rows separately by the bounded UUID set. Grouping by visit avoids multiplying the two histories. Time order is preserved with an ID tie break. The role check, period guard, 5,000-visit and 50,000-event rejection thresholds, audit and export handling remain in place. No index, summary truncation, shared cache or limiter change was introduced.

Both runs returned 2,016 visits and 1,350,252 bytes. SHA-256 signatures matched for flow (`d8ff8326b4af92992137d90f01658a4fe1871f8466f45ec0fd3890a0b3861c62`) and normalized financial output (`64c1628075257a0efb0846e282ada88c3f9ea7201b983852d6e6f383befe226e`). The workflow integration case compares the complete nested projection, status selection and role denial against PostgreSQL. PDF rendering is client-side and outside these timings. CSV and PDF behavior belong to the browser regression.
