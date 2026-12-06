# Verification report

## Repository gates

Node 24.19.0 and pnpm 10.34.9 were used. The existing frozen lockfile includes the exact API queue dependencies. The initial pnpm shim invocation hit a read-only default Corepack cache. Setting `COREPACK_HOME` to an isolated writable directory allowed the pinned tooling to install.

| Command                                               | Outcome                                                                                                                                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                      | Passed in 9.1 s after pin resolution. Prisma is generated explicitly.                                                                                                                           |
| `pnpm db:generate`                                    | Passed. Prisma client generation took 1.34 s on the first check.                                                                                                                                |
| `pnpm db:validate`                                    | Passed.                                                                                                                                                                                         |
| `pnpm lint`                                           | Passed in 19 s. API and web lint passed with zero warnings.                                                                                                                                     |
| `pnpm format:check`                                   | Passed on retry with 24 unchanged legacy exceptions. The sandboxed child launch returned EPERM.                                                                                                 |
| `pnpm typecheck`                                      | Passed in 48 s.                                                                                                                                                                                 |
| `pnpm test`                                           | Passed in 54 s. 69 API, five shared access and seven web tests passed. The access declaration check passed.                                                                                     |
| `pnpm build`                                          | Passed. Turbo recorded 1m28s.                                                                                                                                                                   |
| `pnpm check`                                          | Passed 11 of 11 tasks in 1m12.184s outside the sandbox. The initial formatter launch returned EPERM.                                                                                            |
| `pnpm test:integration`                               | Passed 29 of 29 in 77 s against verified disposable PostgreSQL and Mailpit.                                                                                                                     |
| `pnpm test:integration:full`                          | Passed 29 of 29 in 83 s on the same isolated regression database.                                                                                                                               |
| `pnpm verify:access`                                  | Passed 276 live HTTP checks in 20.631 s against the normal Docker API, including 55 confidentiality and 27 Phase 9 checks.                                                                      |
| `node apps/api/scripts/verify-distributed-limits.cjs` | Passed three milestones in 6.718 s across two independent APIs.                                                                                                                                 |
| Compiled-host Chromium                                | Passed 50 milestones in 5m58.677s against the compiled applications, actual Mailpit and controlled Daraja.                                                                                      |
| Normal Docker Chromium                                | Passed 50 milestones in 6m11.026s, with the normal application images and test-only Mailpit and Daraja overrides.                                                                               |
| Docker recovery controls                              | Passed six assertions covering worker restart policy, API startup with Redis unavailable, AOF persistence, worker rejoin, schedule reload and graceful stop, and PostgreSQL readiness recovery. |
| `git diff --check`                                    | Passed.                                                                                                                                                                                         |
| `pnpm audit --json`                                   | Registry executed. Six advisories, of which five are moderate and one high.                                                                                                                     |
| `pnpm audit --prod --json`                            | Registry executed. One high-severity advisory, the existing Prisma transitive `deepmerge-ts` path.                                                                                              |

The installed BullMQ 6.7.12 requires Node 14.18 or higher and accepts ioredis 5 or higher. ioredis 6.1.1 requires Node 20 or higher. Neither package appears in the advisory output for this locked graph. Existing findings remain open.

The existing API contract inventory and versioned assertion scripts are the reproducible HTTP checks. The installed Postman CLI returned an unknown-command error for `postman status`. Live evidence uses the repository’s HTTP verifiers, the controlled Daraja simulator, and actual Mailpit SMTP capture.

The first integration attempt passed 28 of 29 in 2m49s. The Phase 8 fixture shared the Phase 10 worker setting but still expected its status GET to drive legacy reconciliation. The fixture now explicitly exercises legacy mode with its original assertions. The new Phase 10 test exercises read-only status and concurrent worker recovery of verified, unposted evidence without a second provider query. Both full reruns passed.

Compiled-host startup registered 89 API routes. A fresh install applied all 33 migrations. A separate upgrade applied the three additive migrations over Phase 9 and preserved a pre-upgrade synthetic patient sentinel.

Each final browser suite exercised all 47 prior milestones and three additions. The additions waited for an invitation resend, stopped and restarted the worker during invitation and recovery issuance, and confirmed exactly one payment posting after the tab closed and a simulated checkout query failed. Account, payment and provider setup used synthetic API fixtures. Activation, sign-in, reset, navigation and the cited clinical and privacy actions used Chromium controls.
