# Phase 5 verification

## Workspace and PostgreSQL

- Frozen install, Prisma generation and validation, lint, formatting, typecheck, tests, normal web and API builds, and aggregate check passed.
- The final aggregate run took 22.7s. It exercised 67 API tests, five shared-access tests and one declaration check. The two added API tests protect transport metadata and the malformed directory area response.
- Eight existing web lint warnings and 40 grandfathered formatting entries remained.
- Both PostgreSQL integration entry points passed 19 tests in 38.8s and 29.8s, including admission and transfer competition, finalization races, dispensing and stock competition, forced rollback, sessions and captured SMTP.
- All 233 live authorization checks passed in 7.2s, including 53 confidentiality checks.
- Fresh PostgreSQL applied all 26 migrations. Schema, constraints and historical migrations remained unchanged.
- The refreshed dependency audit returned six advisories and one production-path advisory. The lockfile remained unchanged.

## Browser and Docker

The shared Docker filesystem had roughly 300 MiB available at preflight. The normal Dockerfile and Compose build ran on an isolated rootless Docker daemon backed by a separate tmpfs. Three targets built together in 5m 34.6s. A final API rebuild after preserving the original async directory behavior took 58.0s. The initial API, web and migration sizes were 479 MB, 420 MB and 1.09 GB.

Preflight verified both container database URLs and the disposable PostgreSQL database ending in `_test`. The migration container applied all 26 migrations, API readiness succeeded, web served the compiled application, and both application containers reported UID 1000.

The six existing Chromium authentication scenarios passed against the final API container in 27.3s. They used actual invitation, verification and reset messages from the isolated Mailpit inbox. They covered administrator MFA, patient activation and ownership, password changes and replay rejection after logout.

The clinical smoke passed five rendered workflows in 25.5s. The receptionist opened the registration form, and clinician, lab technician, pharmacist and recovery nurse signed in and opened their department screens. The harness checked that department-specific synthetic records were rendered after their UI requests. It created the patient, visit, note, lab request, stock and recovery fixtures through authenticated requests from browser sessions. It selected Requested for the laboratory list because the inherited empty-status filter returns an empty list. See the [architecture review](11-independent-architecture-review.md).

All five services exited with code 0 after the Compose stop. The isolated database volume and network were removed.

## Hosted CI

Phase 4A hosted CI passed at the starting revision. Phase 5 hosted CI is pending a committed review revision. No live SMTP relay, clinical data or payment provider calls were used.
