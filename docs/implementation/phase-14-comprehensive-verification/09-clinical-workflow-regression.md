# Clinical workflow regression

The PostgreSQL workflow suite exercises the synthetic patient-to-discharge journey and rollback. Extended and database-integrity suites exercise authorized amendments, admission conflicts, bed transfer, discharge and protected lifecycle changes. The hosted Chromium job exercised 50 compiled-host milestones at the starting SHA. See [browser coverage](13-frontend-and-browser-verification.md).

Evidence lives in `apps/api/test/{workflow,extended,database-integrity}.integration.cjs` and `apps/api/scripts/verify-auth-browser.cjs`. The suites cover software invariants and staff permissions. Final clinical signoff still requires witnessed workflows and approval of identity, documentation, medication and laboratory procedures. The full set of clinical exception combinations was not independently witnessed.
