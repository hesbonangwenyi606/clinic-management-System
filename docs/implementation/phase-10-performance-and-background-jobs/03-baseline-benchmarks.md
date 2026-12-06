# Baseline benchmarks

The baseline service came from Phase 9 revision `9c80950a7d8caf79a0c13a397ce15c2944456d30`. The baseline and final runs used the same disposable PostgreSQL database and unchanged fixture rows. The candidate arrival index was absent for the baseline and present after the change. The Phase 10 email and reconciliation tables were empty during report measurements. The benchmark called the report service and serialized its results with no HTTP server or browser. The audit lookup is an unchanged database query used to observe run variance.

The medium fixture has 10,000 patients, 50,000 visits, 100,000 audit entries, 2,500 stock items, 100,000 workflow entries, 25,000 care entries, 16,667 prescriptions, 25,000 invoices and 12,500 payments. Each worker ran its next request after the prior request completed. Each workflow had one warmup call and a five-second sample window at five concurrent callers. The report window was 10–16 January 2025 inclusive in Nairobi. Both runs used Node 24.19.0, PostgreSQL 16.16, eight host logical CPUs, approximately 15.26 GiB of host memory, 128 MB PostgreSQL shared buffers and a PostgreSQL limit of 100 connections. The benchmark Prisma connection limit was 10.

| Workflow            | Dataset | Concurrency | p50 before / after (ms) | p95 before / after (ms) | p99 before / after (ms) | Calls/s before / after | Error rate before / after | Limitations                                               |
| ------------------- | ------- | ----------- | ----------------------- | ----------------------- | ----------------------- | ---------------------- | ------------------------- | --------------------------------------------------------- |
| Financial report    | Medium  | 5           | 119.63 / 37.4           | 157.82 / 52.11          | 179.36 / 58.62          | 40.01 / 127.7          | 0% / 0%                   | Dated report and application serialization.               |
| Patient flow report | Medium  | 5           | 435.84 / 485.31         | 575.8 / 600.19          | 616.61 / 643.96         | 10.73 / 10.15          | 0% / 0%                   | Safety preflight adds work on requests inside the budget. |
| Audit lookup        | Medium  | 5           | 2.18 / 2.06             | 4.05 / 3.82             | 6.36 / 6.75             | 2048.85 / 2151.17      | 0% / 0%                   | Unchanged projection and filter.                          |

The two report response signatures matched after removing the changing financial timestamp and normalizing stock alert order. Result bytes matched for all three scenarios. Each workflow peaked at six database connections including its sampler. The run records CPU time, resident memory and event-loop delay for the Node benchmark process. The shared host and brief report sample limit conclusions about peak capacity. PostgreSQL process CPU and memory, HTTP transmission, browser timings, and capacity at 10–100 concurrent callers were unavailable in this comparison. The audit control varied despite unchanged code.

The first timing run used an asynchronous byte accumulator that could lose increments. The corrected run computed each response size before incrementing the total. A second patient-flow design used Prisma relation counts and showed an avoidable regression. The final bounded SQL preflight reduced that overhead and kept the explicit child budget.

## Sanitized measurements

Baseline

```jsonl
{"dataset":{"patients":10000,"visits":50000,"auditEvents":100000,"stockItems":2500},"node":"v24.19.0","cpuCount":8,"memoryBytes":16382906368,"postgres":"PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit","maxConnections":"100","sharedBuffers":"128MB","measuredLayer":"service and PostgreSQL including JSON serialization"}
{"resultSignatures":{"financial":"64c1628075257a0efb0846e282ada88c3f9ea7201b983852d6e6f383befe226e","flow":"d8ff8326b4af92992137d90f01658a4fe1871f8466f45ec0fd3890a0b3861c62"}}
{"workflow":"financial report","concurrency":5,"elapsedMs":5099,"attempts":204,"errors":0,"p50Ms":119.63,"p95Ms":157.82,"p99Ms":179.36,"requestsPerSecond":40.01,"meanResultBytes":75282,"nodeCpuMs":11514,"maxRssBytes":281706496,"peakDatabaseConnections":6,"eventLoopDelayP99Ms":157.81}
{"workflow":"patient flow report","concurrency":5,"elapsedMs":5407,"attempts":58,"errors":0,"p50Ms":435.84,"p95Ms":575.8,"p99Ms":616.61,"requestsPerSecond":10.73,"meanResultBytes":1350252,"nodeCpuMs":19932,"maxRssBytes":535834624,"peakDatabaseConnections":6,"eventLoopDelayP99Ms":139.46}
{"workflow":"audit lookup","concurrency":5,"elapsedMs":5001,"attempts":10247,"errors":0,"p50Ms":2.18,"p95Ms":4.05,"p99Ms":6.36,"requestsPerSecond":2048.85,"meanResultBytes":8110,"nodeCpuMs":13747,"maxRssBytes":523075584,"peakDatabaseConnections":6,"eventLoopDelayP99Ms":16.46}
```

Final

```jsonl
{"dataset":{"patients":10000,"visits":50000,"auditEvents":100000,"stockItems":2500},"node":"v24.19.0","cpuCount":8,"memoryBytes":16382906368,"postgres":"PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit","maxConnections":"100","sharedBuffers":"128MB","measuredLayer":"service and PostgreSQL including JSON serialization"}
{"resultSignatures":{"financial":"64c1628075257a0efb0846e282ada88c3f9ea7201b983852d6e6f383befe226e","flow":"d8ff8326b4af92992137d90f01658a4fe1871f8466f45ec0fd3890a0b3861c62"}}
{"workflow":"financial report","concurrency":5,"elapsedMs":5043,"attempts":644,"errors":0,"p50Ms":37.4,"p95Ms":52.11,"p99Ms":58.62,"requestsPerSecond":127.7,"meanResultBytes":75282,"nodeCpuMs":5271,"maxRssBytes":238477312,"peakDatabaseConnections":6,"eventLoopDelayP99Ms":17.14}
{"workflow":"patient flow report","concurrency":5,"elapsedMs":5319,"attempts":54,"errors":0,"p50Ms":485.31,"p95Ms":600.19,"p99Ms":643.96,"requestsPerSecond":10.15,"meanResultBytes":1350252,"nodeCpuMs":16218,"maxRssBytes":535322624,"peakDatabaseConnections":6,"eventLoopDelayP99Ms":104.6}
{"workflow":"audit lookup","concurrency":5,"elapsedMs":5004,"attempts":10764,"errors":0,"p50Ms":2.06,"p95Ms":3.82,"p99Ms":6.75,"requestsPerSecond":2151.17,"meanResultBytes":8110,"nodeCpuMs":13843,"maxRssBytes":552194048,"peakDatabaseConnections":6,"eventLoopDelayP99Ms":15.82}
```
