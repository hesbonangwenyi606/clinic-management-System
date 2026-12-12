# Financial and M-Pesa verification

`apps/api/test/financial.integrity.integration.cjs` checks integer monetary values, concurrency, duplicate receipt rejection, audit rollback and simulated provider evidence. `apps/api/test/extended.integration.cjs` exercises historical reversals. `apps/api/test/mpesa-background.integration.cjs` covers durable reconciliation. Existing integration results are indexed in the [register](27-final-verification-register.md).

Service and HTTP report baselines used deterministic synthetic financial fixtures. The service signatures matched the earlier Phase 10 report outputs for the measured windows. Full CSV/PDF parity and all worker-failure permutations under representative load remain open. Daraja provider acceptance and clinic approval of reversal, refund and reconciliation procedures are external.
