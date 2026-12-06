# Database performance and indexing

The previous financial report loaded every stock item, applied the alert predicate in Node, and linearly searched the stock collection for each group of dispensed prescriptions. PostgreSQL now returns only alert rows and aggregates prescription usage with item names. Date comparisons use the existing Nairobi window. All-time outstanding balances and historical reversal-period accounting remain in the same repeatable-read report. Redundant stock materialization was removed. Financial totals, stock alert membership and drug usage matched on the medium fixture.

The patient-flow report previously loaded the nested records before rejecting an oversized result. It now checks up to 5,001 ordered visits and at most 50,001 nested workflow and care records before loading confidential data. Over-budget cases return an explicit 400 with instructions to shorten the period. Count and hydration share a repeatable-read snapshot. Accepted results carry the same fields and chronology. The safety query adds work for accepted reports. The comparable benchmark measured 575.80 ms before and 600.19 ms after at p95.

## Targeted arrival index

The existing `Visit_status_arrivedAt_idx` serves status-specific scans. A date-only patient-flow request sorts by arrival timestamp and visit ID even when no status is selected. The medium fixture showed a sequential scan, 49,712 rejected rows and a separate sort for a one-day window. The additive `Visit_arrivedAt_id_idx` supports that range and stable ordering.

| Plan     | Matching rows | Execution |          Shared buffers | Access path                        |
| -------- | ------------: | --------: | ----------------------: | ---------------------------------- |
| Baseline |           288 |  6.797 ms |                916 hits | Sequential scan and quicksort      |
| Indexed  |           288 |  0.164 ms | One hit and three reads | Index-only scan, zero heap fetches |

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id
FROM "Visit"
WHERE "arrivedAt" >= TIMESTAMP '2025-02-16'
  AND "arrivedAt" < TIMESTAMP '2025-02-17'
ORDER BY "arrivedAt", id
LIMIT 5001;
```

The measurement is an identifier-only query. Other projections may access heap pages. The migration uses a five-second lock acquisition timeout and a transaction. Index creation requires a migration window sized to the actual table and write workload. The schema and 30 historical migrations stay compatible. No index was added to other clinical or financial queries without measured support.

## Audit and other query paths

Mandatory chart and portal audit writes continue on the request path. Batch disclosures keep Phase 9 bounded transactional auditing and failure behavior. The audit action/time lookup uses the existing composite index and was included as an unchanged benchmark control. Existing relationship indexes and bounded page patterns were reviewed in visit, care, prescription, admissions and audit source. The sample did not measure independent clinical endpoint latency, a mixed worker workload, or production-size patient-export throughput.

## Connection budget

The API defaults to eight Prisma connections per process and the worker to four. The configurable checkout timeout defaults to five seconds. One API plus one worker therefore budgets up to 12 runtime connections. Two of each budget 24. Allow separate headroom for schema migration, verification, administration and recovery. The fixture PostgreSQL allowed 100 connections and the direct performance runner used a pool limit of 10, with six measured connections at five concurrent callers. The measurements do not establish parallel worker contention limits. PgBouncer remains outside this change.
