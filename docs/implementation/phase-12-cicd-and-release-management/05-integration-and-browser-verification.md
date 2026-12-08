# Integration and browser verification

Integration CI provisions PostgreSQL 16.16 with `cms_ci_integration_test` and `cms_ci_access_test`; the distributed limiter has its own `_test` database and Redis. Each job is isolated. Migration deploy precedes tests. `CMS_TEST_DATABASE=true` is set. Provider and SMTP calls are disabled in the integration gate.

The release gate invokes `verify-auth-browser.sh`, which creates a fresh, uniquely named PostgreSQL and Mailpit environment, migrates and seeds the synthetic `cms_integration_test` database, and verifies the existing 50 browser milestones. `CMS_TEST_CHROMIUM=/usr/bin/chromium` points to runner Chromium. A fresh local compiled-host rerun passed all 50 milestones in 3m43s after the synthetic Daraja hook was also applied to the worker. The browser suite currently automates compiled-host verification only; normal Docker and production HTTPS targets remain unconfigured hosted jobs.

No assertions were changed. The local script's `docker rm` cleanup was denied by the sandbox without escalation; the three positively identified synthetic test containers were explicitly removed after the run. Hosted job cleanup is runner-scoped.
