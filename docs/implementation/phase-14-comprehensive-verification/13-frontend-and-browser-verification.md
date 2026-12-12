# Frontend and browser verification

The Next.js App Router has 25 page entries. The test files in `apps/web/test` contain eight assertions across API client behavior, account isolation, filters and route normalization. The focused `node --test --test-isolation=none --test-reporter=spec apps/web/test/*.test.mjs` run passed all eight in 0.30 s. The default package command reports two test files for these same cases.

| Pages                                                                              | Regression coverage reviewed                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`, `/login`, `/forgot-password`, `/activate`, `/reset-password`, `/verify-email` | Chromium signs in at the root and follows captured employee/patient invitation, verification and reset links. Dedicated entry points share the authentication screen. Token-specific states are exercised through generated links.                           |
| `/dashboard`, `/patients`, `/visits`                                               | Role-specific navigation and counts, directory search, duplicate warning, demographic correction, visit creation, simulated consultation payment and returning visit history. Patient detail is shown within the patient desk and the visit or chart dialog. |
| `/triage`, `/clinical`, `/laboratory`                                              | Role-specific triage, clinical notes and amendment, encounter chart, lab request, finalization and amendment, lab filter reload and reset, keyboard sorting and dialog focus.                                                                                |
| `/pharmacy`, `/prescriptions`, `/inventory`                                        | Prescription creation, dispensing once, stock decrement, inventory adjustment and movement history, stock conflict refetch with draft preservation. Procurement shares the inventory workspace.                                                              |
| `/admissions`, `/recovery`, `/catering`                                            | Admission, assignment and bed transfer, availability of released bed, recovery and catering notes, discharge.                                                                                                                                                |
| `/appointments`, `/billing`, `/accounting`, `/reports`                             | Booking, attended state and URL filter reload, invoice, cash recording, reversal, expense, CSV and patient-flow PDF. Restricted reconciliation is a view within reports.                                                                                     |
| `/employees`, `/audit`                                                             | Provisioning, replacement invitations, role changes, audit pagination and filters, privacy registration/review and bounded export. Privacy management is within audit.                                                                                       |
| `/portal`                                                                          | Invitation, sign-in, record ownership, denial for unrelated patients, refresh, responsive separation, corrected receipt visibility and switching between patient and staff accounts in one browser.                                                          |

The suite also exercises forbidden direct navigation, browser history, cross-tab logout, stale session rejection, and removal of prior-account data after switching. Its behavior assertions are in [the browser entry point](../../../apps/api/scripts/verify-auth-browser.cjs), [clinical journey](../../../apps/api/scripts/verify-clinical-browser.cjs), [financial journey](../../../apps/api/scripts/verify-financial-browser.cjs), [reconciliation journey](../../../apps/api/scripts/verify-reconciliation-browser.cjs), and [audit/privacy journey](../../../apps/api/scripts/verify-audit-privacy-browser.cjs). The table describes intent and source scope. See the executed results below for the browser actually exercised.

## Executed results

The compiled-host run passed **50 of 50 milestones** on Chromium 158.0.8127.107 and exited zero. Browser execution took 7m04.376s, with about 7m43s end to end including fixture setup and cleanup. The launcher verified the disposable `cms_integration_test` database before applying 33 migrations. Redis used a unique namespace, Mailpit captured email locally, and a loopback Daraja fixture simulated payment callbacks. Each disposable resource was created by the run. This run used the pre-existing compiled application outputs before the Phase 14 color/scroll changes and dependency rebuild.

```sh
profile_dir=$(mktemp -d)
npm pack axe-core@4.10.3 --ignore-scripts --pack-destination "$profile_dir"
tar -xOzf "$profile_dir/axe-core-4.10.3.tgz" package/axe.min.js > "$profile_dir/axe.min.js"
CMS_TEST_FRONTEND_AXE_PATH="$profile_dir/axe.min.js" bash apps/api/scripts/verify-auth-browser.sh
```

The run log is `/tmp/cms14-frontend/compiled-browser.log` on the verification host. The Phase 13 HTTPS production-image browser evidence remains historical. See the [production infrastructure regression](21-production-infrastructure-regression.md) for the exact candidate rerun. An independent normal Docker HTTP browser launch is a separate check.

The WebKitGTK 2.54.3 MiniBrowser smoke passed the public sign-in heading, the direct `/forgot-password` route and back navigation. This used `WebKitWebDriver` on loopback with a private GTK Broadway display and `next start` on port 3097. The first probe sampled before hydration and found no headings. The rerun waited for the expected headings and passed all three assertions. The scripts are under `/tmp/cms14-frontend` on the verification host. This run covers public browser rendering and history. Safari and authenticated WebKit journeys remain unverified.

The separate normal Docker HTTP fixture resolved successfully with `docker compose config --quiet`. It requires a web image built with `NEXT_PUBLIC_API_URL=http://localhost:3001` and the normal `migrate` target. The same-origin HTTPS web artifact uses a different build-time API base. The fixture's configuration check did not start containers or execute browser assertions. The commands below use the fixture prepared on the verification host.

```sh
docker buildx build --load --platform linux/amd64 --target migrate --tag cms-phase14-local:normal-migrate .
docker buildx build --load --platform linux/amd64 --target web --build-arg NEXT_PUBLIC_API_URL=http://localhost:3001 --tag cms-phase14-local:normal-web .
api_image=cms-phase14-local:api
api_identity=$(docker image inspect --format '{{.Id}}' "$api_image")
env -i PATH="$PATH" CMS_NORMAL_EXPECTED_API_ID="$api_identity" bash /tmp/cms14-frontend/run-normal-docker.sh "$api_image" cms-phase14-local:normal-web cms-phase14-local:normal-migrate
```

## Coverage remaining

The December 12 follow-up ran the separate normal Docker HTTP topology with newly built local web and migration images, the local API image, and dedicated synthetic PostgreSQL, Redis, Mailpit and Daraja fixtures. Chromium passed all 50 browser milestones. This run used the lockfile before the follow-up Nest CLI and TypeScript ESLint overrides. It exercised the ordinary Docker application entry points and direct HTTP routing.

Dedicated auth route direct entry, browser forward after protected-route denial, persistent drafts across browser reloads, independent viewport-by-role exercises, and every form's loading, empty, validation and failure states lack exhaustive browser coverage. The suite includes representative cases for those behaviors. Firefox was unavailable in the host browser inventory.
