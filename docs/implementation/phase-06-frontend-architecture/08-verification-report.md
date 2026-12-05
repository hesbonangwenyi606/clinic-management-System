# Verification report

## Engineering and data

| Check                                    | Result                                                                                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen install                           | Passed with Node 24.19.0 and pnpm 10.34.9                                                                                                       |
| Prisma generation and schema validation  | Passed with Prisma 6.19.3                                                                                                                       |
| `pnpm check`                             | 11 Turbo tasks passed in 91.2 seconds wall time on the final application source                                                                 |
| API, shared access, declarations and web | 67 API tests, 5 shared access tests, 1 declaration check and 6 web tests passed                                                                 |
| API contract                             | Existing operations contract tests passed in the API suite. Controller source and schema were unchanged                                         |
| Lint                                     | CLI passed with zero web warnings. The Next build reports that the pre-existing ESLint configuration does not register its Next-specific plugin |
| Prettier                                 | 32 unchanged legacy files accepted by the gate. New and modified files passed                                                                   |
| Disposable PostgreSQL and Mailpit        | 26 migrations applied. Standard integration passed 19 tests in 47.5 seconds, full integration passed 19 tests in 44.8 seconds                   |
| Live HTTP authorization                  | 233 passed in 2.0 seconds, including 180 baseline and 53 confidentiality checks                                                                 |
| Audits                                   | Six current advisories, one on a production path. Advisory IDs match the starting audit                                                         |
| `git diff --check`                       | Passed                                                                                                                                          |

The integration suite exercised the Phase 3 concurrency and rollback cases and the Phase 4 authentication cases, including MFA, session replay and revocation. Its added consultation-status test checks a successful request against a synthetic attempt and verifies no cookie renewal. An earlier assertion expected HTTP 404 from the invalid-attempt path. The API's existing contract is HTTP 400, so the test now uses a valid synthetic attempt and covers the normal polling path.

An intermediate frontend test could not load a TypeScript constructor parameter property using Node's type stripping. The API error class now declares the property explicitly. An exact label locator for the status select matched no elements because the wrapped label includes option text. An isolated Chromium probe confirmed the selector failure. The browser test now targets the combobox by its All statuses option. The implementation updates the query immediately and synchronizes the URL through the Next.js router.

## Browser

The first routed build passed all six existing Chromium authentication scenarios using actual Mailpit messages and a compiled web application. Extended runs passed receptionist patient search, record details, demographic editing and visit creation, unauthorized direct navigation, two-tab logout cleanup, same-tab email verification and patient ownership. The synthetic portal fit the viewport at 375, 768, 1024, 1440 and 1920 pixels. In the final Compose run, browser status selection, refresh and reset passed for both laboratory and appointment lists. Equivalent requests with the old empty status returned no rows. The administrator submitted a lab finalization and amendment through actual forms. The API prepared the synthetic account, order and appointment fixtures. The final host build passed 13 browser scenario groups in 57.5 seconds, including opening the registration payment preview and observing zero provider requests. The host smoke used actual captured email and a disposable database with all 26 migrations. There was no provider payment or real outbound email.

## Containers

The shared Docker filesystem had approximately 2 GiB available. An isolated rootless Docker daemon used the 7.7 GiB temporary memory filesystem. The normal three-target build completed in 8 minutes 6.7 seconds after warming the pinned dependency cache. Image sizes were 479 MB API, 472 MB web and 1.19 GB migration. An earlier overlapping build was stopped to conserve space. The first runtime attempt checked PostgreSQL before its initial startup finished. The isolated override now checks TCP readiness. The next attempt ran the migration target and started the application services, then the temporary daemon received SIGTERM. The Docker daemon was restarted using the same isolated image store.

The updated web target rebuilt in 101.6 seconds. Isolated Compose became ready in 11.1 seconds, confirmed 26 migrated records, and reported UID 1000 for both application processes. The final container-based browser run passed 12 reported scenario groups in 30.3 seconds. The applications shut down with exit code 0 when stopped explicitly. The test project volume and network were removed after the run. The isolated Docker daemon and its temporary store were also removed.

Additional role-specific UI coverage for clinicians, laboratory technicians, pharmacists and recovery staff is outstanding. Dispensing, inventory, admission transfers, recovery, catering, appointment mutations and financial workflows were not independently exercised through the final UI. Their API and database coverage is reported separately.

## Phase 6A

Separate Phase 6A browser and Docker evidence is recorded in the closeout report. See the [Phase 6A closeout](12-final-architecture-closeout.md).

Phase 6A's final aggregate `pnpm check` passed 11 tasks in 66.5 seconds. It compiled the API and web, ran 67 API and seven frontend tests, verified five shared access cases and one declaration check, and passed formatting with 30 unchanged legacy exceptions. The closeout contains newer independent PostgreSQL, Chromium and Compose evidence, including failed checks. See the [Phase 6A closeout](12-final-architecture-closeout.md).
