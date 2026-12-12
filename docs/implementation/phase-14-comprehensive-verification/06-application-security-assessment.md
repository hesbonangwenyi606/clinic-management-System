# Application security assessment

Defensive source and regression review used OWASP ASVS 5.0.0 and the 2023 API Security Top 10 to organize the checks. Tests used synthetic fixtures. [OWASP ASVS](https://asvs.owasp.org/), [OWASP API Security](https://api-security.owasp.org/)

| Risk area                                       | Control reviewed                                                                                                                                                            | Evidence and scope                                                                                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication, sessions and origin checks      | Session cookie configuration and origin enforcement in `apps/api/src/auth/session.ts` and `apps/api/src/app.setup.ts`. Background polls are excluded from trusted activity. | Compiled workflow tests verify revocation, temporary credentials and password rules. Browser and distributed origin and session results are tracked in the final register. |
| Object, property and function authorization     | Deny-by-default route guard, operation permissions, Prisma field selections, department filtering and portal ownership.                                                     | Focused confidentiality and workflow assertions passed. Live role, portal and privacy evidence is tracked in the final register.                                           |
| Input validation, mass assignment and injection | Global DTO whitelist rejects unknown properties. Prisma data access uses structured queries and tagged SQL on reviewed raw-query paths.                                     | Source inspection found no application calls to Prisma raw-unsafe methods. Coverage is bounded to the reviewed paths and regression fixtures.                              |
| XSS and response security                       | React-rendered views, security headers in Next.js and Nginx, API no-store, and framing restrictions.                                                                        | Source inspection found no `dangerouslySetInnerHTML` calls. Headers do not establish coverage of output encoding across every context.                                     |
| Resource consumption                            | Body and rate limits at edge/application, pagination and bounded patient-flow visits/events.                                                                                | Published workload evidence separates rate limited traffic and unexpected errors. Patient-flow latency exceeded the provisional target under concurrency.                  |
| External API trust and SSRF                     | Daraja fetch destinations are configuration-controlled. Production rejects Daraja test settings and requires M-Pesa disabled.                                               | Compiled Daraja simulations passed. Source inspection covered the outbound destination wiring. External-provider acceptance remains pending.                               |
| Configuration and error disclosure              | Production environment validation, protected secret files, request correlation and private exception diagnostics.                                                           | Focused runtime configuration and diagnostic assertions passed on rerun.                                                                                                   |
| Components and supply chain                     | npm advisory review, pinned OCI references and release gates.                                                                                                               | See dependency, container and supply-chain reports.                                                                                                                        |

Executed the compiled confidentiality, runtime-environment, security-workflows and M-Pesa sandbox suites together. The first run under `umask 077` passed 31 of 32 assertions. The broad-permissions test created a file using mode 0644 subject to the restrictive umask, producing 0600. The fixture now explicitly sets 0644 after creating the synthetic file, and the original rejection assertion remains. Rerun under the same umask passed 32 of 32 in 11.7 seconds. The application control itself is unchanged.

```bash
umask 077
node --test --test-isolation=none --test-reporter=spec \
  apps/api/test/security-workflows.test.cjs \
  apps/api/test/confidentiality.test.cjs \
  apps/api/test/runtime-environment.test.cjs \
  apps/api/test/mpesa-sandbox.test.cjs
```

Evidence is in `/tmp/cms14-security/application-controls.log` and `application-controls-rerun.log`. This assessment used source review and existing defensive regression assertions. Dynamic scanning and exhaustive ASVS coverage were outside the executed checks.
