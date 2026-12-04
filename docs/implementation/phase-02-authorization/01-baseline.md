# Phase 2 baseline

Work started on `charles-dev-changes` at `c1d0357e377b2b360a232547135ba00434c24bae`. The branch tracked `origin/charles-dev-changes` and the working tree was clean. The Node.js 24 migration and six monorepo implementation commits were present.

The host reported Node.js 24.19.0 and pnpm 10.34.9. The root retains the `>=24.19.0 <25` engine, pnpm 10.34.9 and Turborepo 2.11.13. The three private workspaces are `@cms/web`, `@cms/api` and `@cms/access`. CI reads the same version pin. Prisma Client and PostgreSQL remain under the API workspace.

| Baseline check                        | Result                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------- |
| Frozen install                        | PASS in 1.41s                                                              |
| Workspace check                       | PASS in 16.40s, 10 Turbo tasks                                             |
| API unit and service tests            | 60/60                                                                      |
| Shared access parity and declarations | 4/4 parity and 1/1 declaration                                             |
| Lint and format                       | Eight existing web warnings and 69 legacy files                            |
| Prisma schema validation              | PASS in 2.51s                                                              |
| PostgreSQL migration                  | 24 migrations applied on each of two disposable databases                  |
| Integration and full alias            | Each 2/2, 11.01s and 11.66s                                                |
| Live authorization verifier           | 180/180 in 6.09s, 27 per standalone clinician                              |
| Registry audit                        | 11 advisories, seven moderate and four high, matching the Phase 1 baseline |

Baseline database runs used separate integration and access databases on a disposable PostgreSQL 16 container bound to loopback. Target names ended in `_test`, opt-in was explicit and external provider credentials were disabled. The audit and previous verification reports remain historical evidence. [Phase 1 runtime closeout](../phase-01-monorepo/08-runtime-compatibility-and-git-closeout.md)

Changes are limited to SEC-01 response and authorization boundaries, compatible frontend consumption and defensive regression coverage. The patient-assignment model and the clinical release policy remain owner decisions. Schema, historical migrations, authentication architecture and dependency versions are outside this change.
