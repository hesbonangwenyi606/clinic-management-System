# Load-testing architecture and datasets

`infrastructure/performance/run-local-benchmarks.sh` provisions a fresh local PostgreSQL 16.16 container and checks the actual random `_test` database before migration and seeding. It binds a compiled test-mode API to a random loopback port, disables payment and external email, and uses one preissued synthetic reviewer session. Each virtual client cycles its assigned operations with a 500 ms pacing period and reads the full response. The native Node runner reuses the existing Prisma fixture and needs no new runtime dependency or workspace.

| Profile          | Patients | Visits | Audit events | Stock items |
| ---------------- | -------: | -----: | -----------: | ----------: |
| Small            |    1,000 |  5,000 |       10,000 |         250 |
| Medium, measured |   10,000 | 50,000 |      100,000 |       2,500 |

The medium database was 117,308,439 bytes and included 25,000 care entries, 16,667 prescriptions, 25,000 invoices and 12,500 payments. The preset does not model every requested table or job. The proposed large fixture and write workloads remain outstanding.

```bash
pnpm exec turbo run build --filter=@cms/api
bash infrastructure/performance/run-local-benchmarks.sh medium
bash infrastructure/performance/run-local-benchmarks.sh small clinic-read-mix
```

Each standard HTTP scenario uses concurrency 5 and 10 with three-second scheduling windows. The HTTP helper also accepts configured stage and duration bounds against a local synthetic target. Selecting one scenario starts a fresh rate-limit history. The full run deliberately retains upstream throttling and records HTTP 429 separately. A stage with no successful requests or with unexpected errors exits nonzero. JSONL collects aggregate latency, rates, bytes and operation-level counts, with no response bodies.
