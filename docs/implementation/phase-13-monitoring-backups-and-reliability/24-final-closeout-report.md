# Phase 13A final operational reliability closeout

## Baseline and scope

Work continued on `charles-dev-changes` at `a7822067e76b2ef29eab6ae06cd1a4f3ca5694f2` from the uncommitted Phase 13 worktree. Existing evidence remains in the Phase 12 and 13 registers. The established counts are 78 API tests, 5 shared access tests, 1 declaration check, 8 frontend cases, 29 standard and 29 full integration tests, 276 live authorization checks including 55 confidentiality checks, 50 browser milestones, 27 recovery milestones, 33 historical migrations, 90 API routes, 3 application workspaces, 11 engineering tasks and 23 formatting exceptions.

## Reproducible HTTPS verification

Run `bash infrastructure/verification/verify-https-release.sh <api-digest-ref> <web-digest-ref> <migration-digest-ref>` with three local repository digest references, each carrying the same source revision. Load the pinned images in both the production and HTTPS fixture Compose files beforehand. The launcher creates unique loopback ports, a disposable database, an isolated Redis namespace, and protected credentials and certificates. It verifies that PostgreSQL selected an empty `_test` database before provisioning and uses the production migration and bootstrap images. The isolated fixture trusts a unique certificate in Node and restricts Chromium certificate acceptance to that fixture key.

The checked-in browser run exited zero in 7m29s and demonstrated all 50 Chromium milestones and four Nginx edge checks on the normal local Docker release images with the HTTPS fixture overlay. The same run verified Next.js runtime headers and an ordered container restart. Temporary raw browser output stayed in a private fixture directory and was removed with the project.

For these results the launcher received these exact local references. Add `--recovery-only` before the first reference to run the focused runtime stage and recorded startup checks.

```bash
bash infrastructure/verification/verify-https-release.sh \
  cms-phase13-local@sha256:45e3909fd77f89bb59b6daaa2837732925d4a96a374eadf8cefd0616d68ab011 \
  cms-phase13-local@sha256:a3dbbd3f0ec39c8a9e2e0d2bfe6ae5267aa4f2433a124f12e03b992a11bc7f97 \
  cms-phase13-local@sha256:c4b920037841be76b0fbbaefdcf822d9cf63109c73d8626c687971753c17d4dd
```

## Runtime failure injection and trust boundary

The production entry points still require immutable manifest validation, authenticated GitHub attestations, release labels, environment compatibility, the backup prerequisite and the shared deployment lock. Phase 13A extracted the post-validation runtime operations into a shared sourced shell function. An isolated rehearsal invokes that same function after separately preparing a verified disposable target. It supplies a fixture state writer and HTTPS readiness check. It does not represent an authenticated production deployment or invoke the production smoke entry point.

| Case                                     | Evidence                                                                                                                                                                                                                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing or invalid backup                | Deployment safety test verifies failure and lock release in a shell fixture. The carried-forward PostgreSQL and MinIO rehearsal exercises signed, wrong-environment, corrupted and invalid backup evidence.                                                                     |
| Incorrect database environment           | Actual migration image rejected the fixture's wrong expected database. The prior signed backup rehearsal rejected wrong-environment evidence.                                                                                                                                   |
| Concurrent release and recovery          | Deployment/rollback lock contention passed in shell fixtures. The runtime stage held a real lock against a competing process. Carried-forward backup and restore checks exercise the same lock.                                                                                 |
| Unavailable authenticated image          | Docker confirmed that a deliberately absent digest was unavailable locally. A registry-authenticated failing pull remains unverified.                                                                                                                                           |
| Migration and grant failure              | The real migration image rejected an invalid target. With the approved fixture target, its Prisma CLI rejected an invalid schema and PostgreSQL separately rejected an injected grants statement. The runtime stage recorded migration failure and kept API and worker stopped. |
| API or worker startup failure            | The real one-shot application images rejected invalid startup configuration.                                                                                                                                                                                                    |
| Failed readiness and smoke               | The fixture observed HTTP 503 for readiness during a PostgreSQL stall. Failed HTTPS smoke in the runtime-stage fixture recorded smoke failure.                                                                                                                                  |
| Interrupted deployment                   | The actual startup entry point is exercised with a rejected interrupted state before Docker, plus mirrored shim tests for production command construction.                                                                                                                      |
| Compatible rollback                      | The runtime rollback path skipped migration and preserved migration, user, patient, payment and audit row counts in the disposable database. Compatibility decisions have separate unit coverage.                                                                               |
| Database or worker incompatible rollback | The actual compatibility checker rejected changed schema and worker contract fingerprints in the deployment safety tests. Authenticated end-to-end rejection remains a release verification item.                                                                               |

The registry-attested full deployment and rollback entry points require an authorized immutable release with GitHub provenance and signed recovery evidence. The current local images support runtime mechanics and controlled service recovery. No registry gate or release security policy changed.

## Recorded release and confidentiality

The 2m28s recovery-only run invoked the actual startup entry point. It rejected an interrupted record before Docker, waited for PostgreSQL and Redis, preserved all six container identities and the verified database counts, and recovered HTTPS readiness. Its adapter limits Compose commands to the fixture project and maps official repositories to local references with identical digests. The actual startup script retains its official repository checks. This was a controlled container restart.

Captured service logs excluded canaries from a PostgreSQL constraint failure, a runtime grants failure, a failed Redis login and an unrecognized callback. Actual backup and deployment preflight failures excluded the supplied secret, and backup refused the shared lock when it was held exclusively. The worker rehearsal also exercised a loopback SMTP rejection and Daraja query failure. Captured output excluded the injected confidential value, provider reference and decrypted email token, with retry-exhaustion and recovery assertions preserved. A Prisma-backed callback issued during PostgreSQL loss returned a generic HTTP 500. Its response and API logs excluded synthetic clinical fields, the callback token and the database password. Production confidential-log acceptance remains separate. The earlier approved worker and recovery evidence is preserved.

## Security, hosted and staging gates

The [Phase 14 security remediation and verification register](25-phase-14-security-remediation-register.md) indexes all 725 High and Critical scanner findings across the ten local images, consolidated to 383 advisory, package, version and target records. The open `deepmerge-ts@7.1.5` advisory remains release-blocking. Security decisions require designated owners and exact artifact evidence. No vulnerability exceptions were approved.

Hosted CI and authenticated GHCR checks against the eventual immutable revision remain open. Reboot of an approved staging host belongs to Phase 15 acceptance. Production still requires independent key custody and recovery evidence, approved notification routing and offsite storage, representative recovery timing, and operational ownership. No public deployment, host reboot, image publication or Phase 14 execution occurred.

## Engineering verification

See the updated [verification register](21-verification-report.md) for local command results and the [Phase 12 verification register](../phase-12-cicd-and-release-management/19-verification-report.md) for carry-forward gates.

## Verdicts

- `PHASE_12_PARTIALLY_COMPLETE`
- `PHASE_13_LOCAL_COMPLETE`

The Phase 13 local verdict covers verified operational capabilities on synthetic fixtures. The security register, authenticated Phase 12 release path, hosted checks, and Phase 15 staging acceptance remain open.

## Git handoff

The worktree remains unstaged. These commands are for an authorized handoff.

```bash
git add -- apps/api/src/app.setup.ts \
  apps/api/src/common/private-exception.filter.ts \
  apps/api/src/config/runtime-environment.ts \
  apps/api/src/health.controller.ts \
  apps/api/src/health/operational-logger.ts \
  apps/api/src/health/operational-metrics.ts \
  apps/api/src/health/worker-metrics.ts \
  apps/api/src/jobs/background-worker.ts \
  apps/api/src/main.ts \
  apps/api/src/worker.ts \
  apps/api/test/operational-metrics.test.cjs \
  apps/api/test/runtime-environment.test.cjs \
  compose.monitoring.yaml \
  compose.prod.yaml \
  infrastructure/monitoring/alertmanager/alertmanager.example.yml \
  infrastructure/monitoring/collectors/postgres-metrics.sql \
  infrastructure/monitoring/collectors/postgres.sh \
  infrastructure/monitoring/collectors/provision-postgres-monitor.sql \
  infrastructure/monitoring/collectors/redis.sh \
  infrastructure/monitoring/grafana/provisioning/dashboards/dashboards.yaml \
  infrastructure/monitoring/grafana/provisioning/dashboards/files/clinic-overview.json \
  infrastructure/monitoring/grafana/provisioning/datasources/prometheus.yaml \
  infrastructure/monitoring/prometheus/alerts.test.yml \
  infrastructure/monitoring/prometheus/alerts.yml \
  infrastructure/monitoring/prometheus/prometheus.yml \
  infrastructure/monitoring/verify-notifications.py \
  infrastructure/nginx/nginx.conf.template \
  infrastructure/verification/verify-monitoring-overlay.sh
git commit -m 'feat(ops): add private health telemetry and monitoring'
```

```bash
git add -- apps/api/scripts/verify-worker-recovery.cjs \
  compose.backup.yaml \
  infrastructure/backup/backup-metadata.cjs \
  infrastructure/backup/backup.sh \
  infrastructure/backup/check-deployment-prerequisite.cjs \
  infrastructure/backup/clinic-cms-backup.service \
  infrastructure/backup/clinic-cms-backup.timer \
  infrastructure/backup/clinic-cms-retention.service \
  infrastructure/backup/clinic-cms-retention.timer \
  infrastructure/backup/migration-history.sql \
  infrastructure/backup/publish-metrics.sh \
  infrastructure/backup/rehearsal-fixtures.sql \
  infrastructure/backup/rehearse.sh \
  infrastructure/backup/retention.py \
  infrastructure/backup/retention.sh \
  infrastructure/backup/test-recovery-keys.ts \
  infrastructure/backup/test-restored-api.cjs \
  infrastructure/backup/test_retention.py \
  infrastructure/backup/upload-backup.sh \
  infrastructure/backup/verify-backup.sh \
  infrastructure/backup/verify-library.sh \
  infrastructure/deployment/apply-release-runtime.sh \
  infrastructure/deployment/deploy.sh \
  infrastructure/deployment/rollback.sh \
  infrastructure/deployment/smoke-test.sh \
  infrastructure/operations/check-storage.sh \
  infrastructure/operations/clinic-cms-stack.service \
  infrastructure/operations/start-deployed-stack.sh \
  infrastructure/postgres/provision.sh \
  infrastructure/postgres/provision.sql \
  infrastructure/postgres/verify-runtime.sh \
  infrastructure/recovery/restore-test.sh \
  infrastructure/verification/check-recorded-release.sh \
  infrastructure/verification/check-release-runtime-failures.sh \
  infrastructure/verification/start-recovery-fixtures.sh \
  infrastructure/verification/verify-dependency-recovery.sh \
  infrastructure/verification/verify-https-release.sh \
  scripts/check-rollback-compatibility.cjs \
  test/deployment-safety.test.cjs \
  test/host-recovery.test.cjs
git commit -m 'feat(ops): add guarded backup recovery and deployment verification'
```

```bash
git add -- .github/workflows/ci.yml \
  .github/workflows/release.yml \
  .github/workflows/security.yml \
  Dockerfile
git commit -m 'ci(release): validate operational fixtures and immutable images'
```

```bash
git add -- README.md \
  docs/implementation/IMPLEMENTATION_ROADMAP.md \
  docs/implementation/phase-12-cicd-and-release-management/19-verification-report.md \
  docs/implementation/phase-12-cicd-and-release-management/PHASE_12_COMPLETION_REPORT.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/01-baseline.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/02-operational-reliability-audit.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/03-monitoring-architecture.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/04-application-health-and-metrics.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/05-structured-logging-and-confidentiality.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/06-postgresql-and-redis-monitoring.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/07-worker-monitoring-and-recovery.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/08-infrastructure-monitoring-and-dashboards.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/09-alerting-and-notification-management.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/10-backup-architecture-and-recovery-objectives.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/11-postgresql-backup-automation.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/12-backup-encryption-and-offsite-storage.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/13-backup-retention-and-integrity.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/14-database-restore-and-disaster-recovery.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/15-financial-reconciliation-after-recovery.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/16-secret-and-encryption-key-recovery.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/17-host-reboot-and-service-recovery.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/18-operational-runbooks-and-incident-management.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/19-deployment-and-backup-integration.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/20-implementation-report.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/21-verification-report.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/22-independent-reliability-and-security-review.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/24-final-closeout-report.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/25-phase-14-security-remediation-register.md \
  docs/implementation/phase-13-monitoring-backups-and-reliability/PHASE_13_COMPLETION_REPORT.md \
  docs/production-readiness/11-deployment-runbook.md \
  docs/production-readiness/12-production-release-checklist.md
git commit -m 'docs(ops): record Phase 13 and Phase 13A closeout evidence'
```

### Modified files (28)

- `.github/workflows/ci.yml`
- `.github/workflows/release.yml`
- `.github/workflows/security.yml`
- `Dockerfile`
- `README.md`
- `apps/api/src/app.setup.ts`
- `apps/api/src/common/private-exception.filter.ts`
- `apps/api/src/config/runtime-environment.ts`
- `apps/api/src/health.controller.ts`
- `apps/api/src/jobs/background-worker.ts`
- `apps/api/src/main.ts`
- `apps/api/src/worker.ts`
- `apps/api/test/runtime-environment.test.cjs`
- `compose.prod.yaml`
- `docs/implementation/IMPLEMENTATION_ROADMAP.md`
- `docs/implementation/phase-12-cicd-and-release-management/19-verification-report.md`
- `docs/implementation/phase-12-cicd-and-release-management/PHASE_12_COMPLETION_REPORT.md`
- `docs/production-readiness/11-deployment-runbook.md`
- `docs/production-readiness/12-production-release-checklist.md`
- `infrastructure/deployment/deploy.sh`
- `infrastructure/deployment/rollback.sh`
- `infrastructure/deployment/smoke-test.sh`
- `infrastructure/nginx/nginx.conf.template`
- `infrastructure/postgres/provision.sh`
- `infrastructure/postgres/provision.sql`
- `infrastructure/postgres/verify-runtime.sh`
- `scripts/check-rollback-compatibility.cjs`
- `test/deployment-safety.test.cjs`

### Added files (75)

- `apps/api/scripts/verify-worker-recovery.cjs`
- `apps/api/src/health/operational-logger.ts`
- `apps/api/src/health/operational-metrics.ts`
- `apps/api/src/health/worker-metrics.ts`
- `apps/api/test/operational-metrics.test.cjs`
- `compose.backup.yaml`
- `compose.monitoring.yaml`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/01-baseline.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/02-operational-reliability-audit.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/03-monitoring-architecture.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/04-application-health-and-metrics.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/05-structured-logging-and-confidentiality.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/06-postgresql-and-redis-monitoring.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/07-worker-monitoring-and-recovery.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/08-infrastructure-monitoring-and-dashboards.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/09-alerting-and-notification-management.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/10-backup-architecture-and-recovery-objectives.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/11-postgresql-backup-automation.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/12-backup-encryption-and-offsite-storage.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/13-backup-retention-and-integrity.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/14-database-restore-and-disaster-recovery.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/15-financial-reconciliation-after-recovery.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/16-secret-and-encryption-key-recovery.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/17-host-reboot-and-service-recovery.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/18-operational-runbooks-and-incident-management.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/19-deployment-and-backup-integration.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/20-implementation-report.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/21-verification-report.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/22-independent-reliability-and-security-review.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/24-final-closeout-report.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/25-phase-14-security-remediation-register.md`
- `docs/implementation/phase-13-monitoring-backups-and-reliability/PHASE_13_COMPLETION_REPORT.md`
- `infrastructure/backup/backup-metadata.cjs`
- `infrastructure/backup/backup.sh`
- `infrastructure/backup/check-deployment-prerequisite.cjs`
- `infrastructure/backup/clinic-cms-backup.service`
- `infrastructure/backup/clinic-cms-backup.timer`
- `infrastructure/backup/clinic-cms-retention.service`
- `infrastructure/backup/clinic-cms-retention.timer`
- `infrastructure/backup/migration-history.sql`
- `infrastructure/backup/publish-metrics.sh`
- `infrastructure/backup/rehearsal-fixtures.sql`
- `infrastructure/backup/rehearse.sh`
- `infrastructure/backup/retention.py`
- `infrastructure/backup/retention.sh`
- `infrastructure/backup/test-recovery-keys.ts`
- `infrastructure/backup/test-restored-api.cjs`
- `infrastructure/backup/test_retention.py`
- `infrastructure/backup/upload-backup.sh`
- `infrastructure/backup/verify-backup.sh`
- `infrastructure/backup/verify-library.sh`
- `infrastructure/deployment/apply-release-runtime.sh`
- `infrastructure/monitoring/alertmanager/alertmanager.example.yml`
- `infrastructure/monitoring/collectors/postgres-metrics.sql`
- `infrastructure/monitoring/collectors/postgres.sh`
- `infrastructure/monitoring/collectors/provision-postgres-monitor.sql`
- `infrastructure/monitoring/collectors/redis.sh`
- `infrastructure/monitoring/grafana/provisioning/dashboards/dashboards.yaml`
- `infrastructure/monitoring/grafana/provisioning/dashboards/files/clinic-overview.json`
- `infrastructure/monitoring/grafana/provisioning/datasources/prometheus.yaml`
- `infrastructure/monitoring/prometheus/alerts.test.yml`
- `infrastructure/monitoring/prometheus/alerts.yml`
- `infrastructure/monitoring/prometheus/prometheus.yml`
- `infrastructure/monitoring/verify-notifications.py`
- `infrastructure/operations/check-storage.sh`
- `infrastructure/operations/clinic-cms-stack.service`
- `infrastructure/operations/start-deployed-stack.sh`
- `infrastructure/recovery/restore-test.sh`
- `infrastructure/verification/check-recorded-release.sh`
- `infrastructure/verification/check-release-runtime-failures.sh`
- `infrastructure/verification/start-recovery-fixtures.sh`
- `infrastructure/verification/verify-dependency-recovery.sh`
- `infrastructure/verification/verify-https-release.sh`
- `infrastructure/verification/verify-monitoring-overlay.sh`
- `test/host-recovery.test.cjs`

### Deleted files (0)

None.
