# Phase 7 verification

The starting revision passed hosted Phase 6 CI. The Phase 7 changes are unstaged and have no hosted revision.

| Check                                     | Actual result                                                                                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen install                            | Passed in 1.8 seconds.                                                                                                                          |
| Prisma generate and validate              | Passed in 3.2 and 2.6 seconds. No schema change.                                                                                                |
| Lint and formatting                       | Passed in 8.6 and 9.1 seconds with zero frontend lint findings and 30 grandfathered formatting exceptions.                                      |
| Typecheck, tests and build                | Passed in 58.4, 16.2 and 35.4 seconds on the initial change set. The final aggregate run passed all 11 tasks in 46.8 seconds.                   |
| API, access, declaration and frontend     | 67 API tests, five access tests, one declaration check and seven frontend tests passed.                                                         |
| Standard and full PostgreSQL verification | 19 tests passed per entry point in 41.6 and 38.8 seconds. The disposable database applied all 26 migrations.                                    |
| Live authorization                        | 233 checks passed, including 53 confidentiality checks. All three clinician tiers passed their independent checks. NestJS registered 72 routes. |
| Dependency audit                          | Six advisories remain, one high and five moderate. One high advisory is on an existing production path. No dependency changes.                  |
| Git diff                                  | `git diff --check` passed. No staged changes.                                                                                                   |

The first host Chromium run stopped during the administrator enrollment assertion with HTTP 401. The harness used the previous TOTP step near its expiry boundary. The retry adds a margin before submitting that step. Production MFA remains unchanged.

## Compiled-host Chromium

All 29 scenario milestones passed in 92.7 seconds of browser execution and 105.0 seconds including isolated setup. Genuine Mailpit emails drove invitation, patient activation, verification and reset. The patient registration screen used the consultation preview. Two existing matching patients were created through the authorized API using equal synthetic demographics and no ID, reproducing the historical ambiguity. Reception reviewed both patient numbers and could continue. The preview generated no provider request, so the run does not attest to payment-driven registration persistence.

| Journey           | Actual browser evidence                                                                                                                                                                                                                                                                                                    | Fixture setup                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Outpatient        | Attendant saved a numeric pulse with no fabricated temperature. Clinician documented care, corrected it, requested a lab investigation and prescribed. Laboratory technician finalized and amended. Pharmacist dispensed, then the clinician completed the visit and the authorized chart retained the associated records. | Synthetic patient, visit and stock.                           |
| Inpatient         | Clinician admitted and transferred the patient, then discharged and verified status. Recovery nurse and catering staff documented care. A one-shot synthetic 409 followed by a real availability refresh preserved the transfer reason. The real transfer released the former bed.                                         | Eligible visit and two beds.                                  |
| Returning patient | Opened a follow-up visit from the patient desk and verified the previous completed chart remained byte-for-byte equivalent as a JSON value.                                                                                                                                                                                | Patient and previous visit from the outpatient journey.       |
| Correction        | Clinician retained the original note and added a reasoned amendment. Laboratory technician finalized, then amended an immutable result.                                                                                                                                                                                    | Synthetic working encounter.                                  |
| Patient portal    | Activated through an actual Mailpit invitation, signed in, verified ownership and denial of an unrelated patient, and switched between account types.                                                                                                                                                                      | Synthetic patient and authorized portal account provisioning. |

Existing administration and finance UI coverage passed, including employee roles, appointment attendance, manual cash recording, reversal, expenses and PDF/CSV export. No patient records, provider credentials or external mail delivery were used.

## Normal Docker images

The shared filesystem had approximately 1.6 GB available before the build. The normal Compose targets used a temporary rootless daemon with its own storage. API, web and migration images built in 11 min 6 s. The cold package and Prisma-engine download was the main delay. The resulting images were 478,677,337, 473,885,216 and 1,193,129,572 bytes respectively.

Isolated Compose startup took 11.6 seconds. Readiness passed, all 26 migrations applied to the verified disposable database, API and web ran as UID 1000, and Mailpit captured actual authentication emails. The browser run used the normal application containers, loopback bindings and the pinned Mailpit image.

All 29 containerized Chromium milestones passed in 95.3 seconds. API and web shut down with exit code 0. The isolated Compose project removed its test database volume, containers and network. The complete build and smoke run took 13 min 31 s.
