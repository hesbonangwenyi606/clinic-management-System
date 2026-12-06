# Verification report

See the completion report for the closeout results and outstanding checks. Verification used synthetic databases with names ending in `_test`, explicit test mode, Mailpit, and controlled provider fixtures. Application-level database and authorization checks ran against local isolated services.

## Engineering checks

| Command                          | Result                                                                                  | Wall time                                           |
| -------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Passed with the pinned lockfile and pnpm 10.34.9.                                       | 4.6 s                                               |
| `pnpm db:generate`               | Prisma 6.19.3 client generated after the authorized engine fetch.                       | Generation also runs during each integration suite. |
| `pnpm db:validate`               | Valid Prisma schema.                                                                    | 0m1.866s                                            |
| `pnpm lint`                      | Passed.                                                                                 | 0m4.099s                                            |
| `pnpm format:check`              | Passed with 26 unchanged legacy exceptions.                                             | 0m6.744s                                            |
| `pnpm typecheck`                 | Passed.                                                                                 | 0m8.959s                                            |
| `pnpm test`                      | 68 API tests, five shared access tests, one declaration check and seven frontend tests. | 0m19.751s                                           |
| `pnpm build`                     | API and web builds passed.                                                              | 0m4.043s                                            |
| `pnpm check`                     | Passed 11 Turbo tasks with the repository format gate.                                  | 0m27.525s                                           |
| `git diff --check`               | Passed.                                                                                 | 0m0.025s                                            |

The compiled suite includes the operations API contract and controlled M-Pesa sandbox tests. No production or external sandbox transaction was sent. The full and production dependency advisories returned the existing five moderate findings and one high finding overall, and one high production-path finding in `deepmerge-ts`. Advisory commands exit nonzero when findings are present.

## Failed attempts and corrections

- Initial dependency invocation could not create Corepack cache under the home directory. Pinned pnpm was downloaded to a temporary cache and frozen installation succeeded. Prisma generation required authorized network access to fetch its pinned engine.
- Initial format check encountered a sandbox subprocess restriction. The subsequent ordinary Prettier check identified a changed exception filter requiring formatting. That file was formatted. The portal unit fixture also needed an audit writer to model the new required write.
- Initial parallel engineering and integration builds competed for the same API build output. Checks were rerun sequentially. Finance integration teardown was corrected to remove test portal accounts' new audit rows before deleting those test accounts. Fresh databases eliminated residual fixtures left by failed runs.
- A full integration run exposed a serializable conflict between status polling and concurrent association. The association now retries only PostgreSQL serialization conflicts within a bounded limit. The guarded payment posting predicates continue to reject stale or already-settled evidence.
- The first Chromium attempt shared rate-limit state with the live authorization verifier. A fresh browser run reached the new Phase 9 UI and exposed a selector that expected a patient number in a directory row that renders the name. The verifier now searches by number and selects the rendered name.
- Two baseline-upgrade launch attempts could not load a temporary Prisma configuration. Direct deployment from the baseline schema and original migrations succeeded.

## PostgreSQL, authorization and browser results

| Check                        | Result                                                                                                                                    | Wall time |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `pnpm test:integration`      | 24 passed, 0 skipped. Includes live SMTP capture and provider HTTP simulation.                                                            | 37.257 s  |
| `pnpm test:integration:full` | 24 passed, 0 skipped, in a separate fresh database.                                                                                       | 30.227 s  |
| `pnpm verify:access`         | 276 HTTP checks. 194 baseline permission checks, 55 confidentiality checks including two new clinical reads, and 27 audit/privacy checks. | 11.426 s  |
| Compiled-host Chromium       | 47 milestones, including the baseline 40 and seven added audit, privacy and account-switching milestones.                                 | 142.898 s |
| `pnpm audit --json`          | Registry check completed with six advisories, five moderate and one high.                                                                 | 2.072 s   |
| `pnpm audit --prod --json`   | Registry check completed with one high advisory in `deepmerge-ts`.                                                                        | 1.488 s   |

Compiled-host startup reported 89 API route registrations. Browser steps exercised actual edits, clinical actions, payments, registration and review of a privacy request, export download, and same-tab administrator, staff and patient switching. Synthetic records and external callback payloads were prepared through controlled test fixtures. The repository API contract ran in the compiled suite. Postman CLI status was unavailable on the installed version, so the repository's contract checks and authenticated live verifier supplied the evidence.

An intermediate Compose run exposed a test waiting for any patient dialog to close after editing. The edit dialog intentionally returns to the read-only dialog. The verifier now checks the edit dialog by accessible name. An intermediate authorization retry attempted startup while the integration compiler was replacing its output. The separate post-build retry passed.

The final live verifier temporarily rejected new chart, patient portal and export audit events in its disposable database. Each authorized request returned a generic 500 with a matching request ID and no confidential response. The patient directory remained available. The verifier removed the temporary constraint.

Baseline reproduction first encountered an offline package-cache miss. The frozen online installation succeeded. A synthetic admission created with inconsistent timestamps was correctly rejected by the existing chronology constraint. The corrected reproduction used a fresh database and reproduced all three read gaps.

## Normal Docker images and Compose

The normal API, web and migration Dockerfile targets built successfully. The final Compose run used the rebuilt API image and the same web and migration images, with PostgreSQL 16, Mailpit, and the local Daraja simulator. The database name was verified before starting migrations. All 30 migrations applied, the API reported readiness, the web served requests, and Mailpit captured workflow messages. The API and web each ran as UID 1000 and exited with code 0 on stop. Compose removed its isolated containers and network.

Chromium passed all 47 milestones in 143.268 seconds after the final callback replay correction. The compiled-host result above preceded that correction. The final Compose run exercised the same browser suite on the corrected API image.
