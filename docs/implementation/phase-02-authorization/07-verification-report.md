# Verification report

Verification used Node.js 24.19.0, pnpm 10.34.9 and Turborepo 2.11.13 on Linux. Listed workspace command times are rounded wall times from the sequential check runner. Integration tests and Docker verification overlapped some of these checks.

| Command                                                             | Result                                                       | Time              |
| ------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------- |
| `pnpm install --frozen-lockfile`                                    | PASS, same lockfile                                          | 2s                |
| `pnpm db:generate`                                                  | PASS, Prisma 6.19.3                                          | 7s                |
| `pnpm db:validate`                                                  | PASS                                                         | 11s               |
| `pnpm lint`                                                         | PASS, eight existing web warnings                            | 9s                |
| `pnpm format:check`                                                 | PASS, 58 unchanged legacy files compared with 69 at baseline | 12s               |
| `pnpm typecheck`                                                    | PASS, both apps and one declaration check                    | 31s               |
| `pnpm test`                                                         | PASS, 65 API tests and the shared access suite               | 8s                |
| `pnpm build`                                                        | PASS, both apps, Prisma generation before API                | 6s                |
| `pnpm check`                                                        | PASS, 10 Turbo tasks                                         | 33s               |
| `git diff --check`                                                  | PASS                                                         | Less than 1s      |
| `node --test --test-isolation=none packages/access/access.test.cjs` | PASS, 5/5                                                    | 0.06s test runner |
| `pnpm db:deploy`, integration database                              | PASS, 24 migrations                                          | 5.59s             |
| `pnpm test:integration`                                             | PASS, 2/2                                                    | 39.83s            |
| `pnpm test:integration:full`                                        | PASS, 2/2 through the full alias                             | 35.42s            |
| `pnpm db:deploy`, access database                                   | PASS, 24 migrations                                          | 3.64s             |
| `pnpm verify:access`                                                | PASS, 223 HTTP checks                                        | 6.48s             |

Five new API tests cover defensive response contracts and the guard before chart lookup. One new shared test checks the chart grant against all role types while preserving the original parity checks. The existing portal unit test verifies ownership, account activity and the session generation on the data access paths. No new formatter exception was added.

The 223 live checks include all 180 baseline checks and 43 confidentiality checks. All three standalone clinicians passed their original 27-check matrix, and the additional checks covered clinical chart data, combined roles, each other department role, independent billing scope, archived portal sessions and unauthenticated access. Returned data was checked recursively against synthetic markers and exact allowlists for the administrative responses. Integration and access used separate verified loopback `_test` databases on a disposable PostgreSQL 16 container, with opt-in and providers disabled. Processes and containers were cleaned up.

The registry returned the same 11 advisory IDs, four high and seven moderate, in the baseline and final runs. Dependency, workspace, schema, migration and CI configuration diffs are empty. Both existing GitHub Actions jobs invoke the test entry points that received the new checks. Hosted runs remain pending.

## Docker

The existing API, migration and web Docker targets built in 78s, 51s and 61s, respectively, using the frozen install and pinned Node.js 24 base image. Each image reported Node.js 24.19.0 and runtime UID 1000. Temporary application image tags were removed.

## Browser

Chromium 158.0.8127.107 passed four isolated browser scenarios in 42.37s. The smoke used the built web and API applications, disposable PostgreSQL with all 24 migrations and a synthetic fixture for each role. Browser requests were limited to loopback.

- Administrator login, dashboard, prefilled authorized alert editor and logout passed.
- Reception registration form reached the consultation panel. The authenticated browser session then exercised the separate registration API and received 201. Reception search, administrative details, edit, visit creation, metadata-only workflow history and logout passed. The browser had no chart trigger and the API denied chart access with 403. Administrative network responses passed recursive marker exclusion.
- Clinician login, chart access with expected clinical fixtures, clinical note creation, lab request, pharmacy and recovery navigation, and logout passed.
- Patient portal login, own-record response, included finalized result, exclusion of unrelated and unreleased markers, and logout passed.

Earlier browser attempts encountered ambiguous locators, a patient-picker query that did not match the API’s single-term search, and a host startup retry during concurrent Nest recompilation of `dist`. The final runner used scoped locators, patient-number search and a stable dist snapshot. The provider-dependent payment completion path was skipped. No external providers or real patient information were used. The test database and browser server processes were removed.
