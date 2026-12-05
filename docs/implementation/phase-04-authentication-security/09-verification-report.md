# Verification report

Database and email checks used disposable PostgreSQL 16 databases ending in `_test`, explicitly checked targets, loopback capture and synthetic identities. Live providers were disabled.

| Check                                                   | Result                                                                                                                                                                                                                                                            |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen install, Prisma generation and validation        | Passed with pinned Node and pnpm.                                                                                                                                                                                                                                 |
| Lint and formatting                                     | Eight existing web warnings, 40 unchanged grandfathered files and no new exceptions.                                                                                                                                                                              |
| Typecheck, production builds, tests and aggregate check | 65 API tests, five shared access tests and one declarations check passed. API and web compiled. The aggregate check completed in 43.1s.                                                                                                                           |
| Integration and full integration                        | 18 passed in each entry point. The final standard and full runs took 31.9s and 23.4s. Each includes nine existing tests, eight authentication scenarios and the suite entry.                                                                                      |
| Live HTTP authorization                                 | 233 checks passed, including all 53 confidentiality expectations.                                                                                                                                                                                                 |
| Browser                                                 | Six scenarios passed in 44.4s in the final Chromium run against the compiled application and Mailpit. Coverage includes enrollment and privileged sign-in, employee and patient activation, verification, recovery, password change, logout and portal ownership. |
| Migration                                               | Fresh 26-migration install, representative 25-to-26 upgrade and transactional DDL failure rehearsal passed.                                                                                                                                                       |
| Capture containers                                      | Mailpit ran with the pinned image, passed inbox API and SMTP delivery tests and started through the development overlay.                                                                                                                                          |
| Normal Docker targets                                   | API build failed during frozen dependency installation with ENOSPC. Docker storage dropped from about 650 MiB free to 46 MiB before cleanup. Web and migration target builds and full Compose smoke were not run after the shared install failed.                 |
| Hosted CI                                               | Phase 3 passed. Phase 4 has no hosted run for this uncommitted work.                                                                                                                                                                                              |

To repeat the browser check, build with `pnpm build`, make Chromium and Playwright Core available, then run:

```sh
CMS_TEST_PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core \
  bash apps/api/scripts/verify-auth-browser.sh
```

The browser harness requires free ports 3000 and 3001 and creates disposable PostgreSQL and Mailpit containers. Set `CMS_TEST_CHROMIUM` if your Chromium executable differs from the default.

HTTP inspection confirmed the API no-store response, framing denial, MIME sniffing prevention, no-referrer and Permissions Policy. The compiled web served its existing framing, object and base-URI CSP. Production HSTS and Secure-cookie behavior remain part of deployment smoke verification.

## Phase 4A rerun

The 18-test integration count above is the original Phase 4 evidence. Phase 4A added an HTTP session scenario and reran engineering, integration, authorization and Chromium verification. The final aggregate engineering check passed in 29.3s with the same 65 API tests, five shared access tests, one declarations check, eight lint warnings and 40 grandfathered files. Standard and full integration each passed 19 tests (23.4s and 36.7s). The 233 authorization checks passed in 6.9s. The compiled host application passed all six Chromium scenarios in 19.6s. The new integration test proves renewal beyond 15 minutes and rejection after idle expiry, the absolute cutoff, logout, deactivation and an additional privileged role without MFA.

All three normal images built in an isolated Docker daemon. The full Compose project applied all 26 migrations and passed six containerized Chromium scenarios in 23.4s. API and web ran as UID 1000. All five containers exited 0. See the [Phase 4A closeout](12-final-review-and-container-closeout.md) for build timings, sizes and storage recovery.
