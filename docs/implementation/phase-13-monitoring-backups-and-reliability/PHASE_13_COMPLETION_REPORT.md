# Phase 13 completion report

## A. Executive summary

Implemented private operational monitoring, alert routing, encrypted PostgreSQL backup, verified S3-compatible transfer, retention, controlled restore, release-aware startup and a backup prerequisite for deployment. OPS-02 and OPS-05 advance from capability gaps to tested local capabilities. OPS-01, OPS-03, PERF-03, PERF-04, PRIV-01, PRIV-02, SEC-07 and QA-01 are addressed through recovery controls, privilege and record-integrity checks, instrumentation and regression evidence. Operational acceptance remains partial.

## B. Starting state

The branch was `charles-dev-changes` at `a7822067e76b2ef29eab6ae06cd1a4f3ca5694f2`, with existing Phase 13 edits. Node 24.19.0 and pnpm 10.34.9 matched the pins. Prisma 6.19.3, Next.js 15.5.29, NestJS 11.2.10, PostgreSQL 16.16, Redis 8.4.4, BullMQ 6.7.12 and ioredis 6.1.1 define the runtime baseline. Approved execution reached Docker Engine 29.10.1 and Compose 5.8.1. The worktree filesystem had 32 GB free and the host had 1.8 GiB of available memory at the start of the follow-up. The three application workspaces and all 33 historical migrations were preserved. [Baseline](01-baseline.md)

## C. Operational audit

The audit identified gaps in paging, queue visibility, automated encrypted offsite backup and verified service recovery. It also found startup file creation and lock defects, unsafe cleanup of populated restore targets, an inconsistent immutable manifest upload and overbroad backup privileges. Phase 13 preserved the original database audit protections, request correlation and durable background job records. Follow-up review corrected the deployment target and backup transport gaps described below. [Operational audit](02-operational-reliability-audit.md)

## D. Monitoring architecture

The optional overlay runs digest-pinned Prometheus, Grafana, Alertmanager and Node Exporter plus PostgreSQL and Redis collectors. Management access binds to host loopback. Scrapes use private networks, and API and worker metrics require a bearer token. No monitoring container has Docker socket access. Resource caps total about 960 MiB across the six monitoring services, and Prometheus has a 2 GB retention target plus head and WAL space. [Monitoring architecture](03-monitoring-architecture.md)

## E. Application observability

Process liveness stays independent of infrastructure outages. PostgreSQL readiness returns a generic 503 on its deadline, shares in-flight probes and recovers when PostgreSQL becomes responsive again. Metrics use bounded route templates and classes. Production logs use structured, sanitized operational fields, and Nginx logs omit raw request paths and query strings. Loopback TLS verification rejected public metrics access and excluded synthetic confidentiality canaries. [Health and metrics](04-application-health-and-metrics.md) · [Logging](05-structured-logging-and-confidentiality.md)

## F. Infrastructure monitoring

Restricted PostgreSQL and Redis identities supply numeric health, resource and persistence metrics. Grafana provisions its dashboard from source, while Node Exporter supplies filesystem, CPU, memory and network data. The Compose rehearsal confirmed management access, authenticated Grafana queries, live scrapes, Prometheus restart and continued API readiness during monitoring loss. Container-specific runtime inspection still uses scoped Docker commands. [PostgreSQL and Redis](06-postgresql-and-redis-monitoring.md) · [Dashboards](08-infrastructure-monitoring-and-dashboards.md)

## G. Background job reliability

The synthetic recovery drill killed a running worker during a provider status query, recovered the stalled job after the PostgreSQL claim expired and verified one payment, one patient registration and one confirmation audit event. It also exercised retry exhaustion and a SIGTERM that let an active reconciliation complete before exit. The worker and API remain independently supervised processes built from the same image. [Worker recovery](07-worker-monitoring-and-recovery.md)

## H. Alerting

Prometheus rules cover availability, resource and error thresholds, backlog and backup freshness. Alertmanager groups and deduplicates notifications and can report recovery. Rule tests and authenticated synthetic loopback firing and recovery passed. Production recipients, escalation ownership and delivery routing require activation. [Alerts](09-alerting-and-notification-management.md)

## I. Backup architecture

A schema-scoped PostgreSQL reader creates a consistent custom-format dump. The host timer proposes hourly execution with up to five minutes of jitter. The proposed one-hour RPO requires measurement and may be exceeded with jitter or failed backups. The proposed four-hour RTO requires a representative recovery exercise. Point-in-time recovery remains outside the implemented logical backup design. [Recovery objectives](10-backup-architecture-and-recovery-objectives.md) · [Backup automation](11-postgresql-backup-automation.md)

## J. Encryption and offsite storage

GnuPG encrypts the backup with an approved public key and integrity protection. rclone verifies ciphertext and manifest readback from an explicit namespace. The MinIO rehearsal proved actual encrypted transfer and verified that inherited endpoint settings cannot override the protected remote configuration. Approved offsite storage policy, TLS, provider credentials and independent key custody remain activation requirements. [Offsite storage](12-backup-encryption-and-offsite-storage.md) · [Key recovery](16-secret-and-encryption-key-recovery.md)

## K. Retention

Local retention supports dry runs, canonical artifacts, hold markers, checksum validation and preservation of the latest verified recovery point. The initial policy keeps hourly copies for 24 hours plus daily, weekly and monthly tiers. Offsite expiration and deletion are governed by a separate provider identity. [Retention](13-backup-retention-and-integrity.md)

## L. Restoration

The final PostgreSQL 16.16 and MinIO rehearsal passed 27 milestones and both signed deployment prerequisite checks. It restored clinical and financial rows, grants, audit protection, migration history, constraints, sequence state and protected MFA and outbox data. The restricted restored API served the checked records. Total time was 1m56s, with 8 seconds for backup and transfer, 3 seconds for archive restoration and 33 seconds for data and runtime validation. [Restoration](14-database-restore-and-disaster-recovery.md)

## M. Financial recovery

Recovery keeps external operations paused until finance reconciles activity after the snapshot boundary. The restored fixture matched 18,000 cents invoiced, 11,000 cents paid gross and 7,000 cents unreversed net. The controlled provider drill demonstrated one posting across interruption and retry. [Financial recovery](15-financial-reconciliation-after-recovery.md)

## N. Host recovery

Release-aware startup locks maintenance, checks the recorded release, waits for ready dependencies and starts the recorded application image references. It refuses interrupted state and keeps migrations and administrator bootstrap separate. The active release checks use a Docker shim. A separate containerized HTTPS drill stopped and restarted the services in dependency order, preserved the six container identities, migration and user counts, and recovered HTTPS readiness. An actual operating system reboot remains open. [Host startup](17-host-reboot-and-service-recovery.md)

## O. Deployment integration

Deployment and rollback share the maintenance lock and require a recent same-environment offsite-verified backup plus independently signed restore evidence. The protected environment file supplies target identity consistently across preflight, Compose, smoke checks and boot. Rollback keeps the current compatible schema. [Deployment](19-deployment-and-backup-integration.md)

## P. Verification

The 11 engineering tasks, both 29-case integration runs, all 276 live authorization checks and distributed Redis limits passed. All 50 browser milestones passed on the compiled host and subsequently on freshly built local container images over loopback HTTPS. The full Nginx edge verifier and direct Next.js runtime header check also passed. The register lists commands, durations, test counts, failures and exact coverage. [Verification register](21-verification-report.md)

## Q. Independent review

Reviewers reproduced and corrected Docker loopback management failures, Grafana startup locking, mismatch between deployment evidence and the effective Compose target, a backup textfile publication failure and inherited rclone endpoint overrides. They reran the functional checks. Actual boot and end-to-end immutable release failure handling still require evidence. [Independent review](22-independent-reliability-and-security-review.md)

## R. Phase 12 carry-forward

Actionlint and all five distinct upstream action pins were verified. Fresh local image builds and the disposable HTTPS browser and edge suite passed. The dependency audit still reports one high advisory, and scans of application and supporting images found unresolved High and Critical findings. Published release runtime, end-to-end deploy and rollback failure injection, and hosted CI remain open. [Phase 12 verification](../phase-12-cicd-and-release-management/19-verification-report.md)

## S. External activation

Approval is required to select hosting, configure an offsite provider and validate its deletion controls, assign notification and incident owners, establish key custody, install services and approve business recovery targets, clinical retention and financial reconciliation. All execution used disposable local infrastructure and synthetic data. No image was published or real notification delivered. Phase 14 was not started.

## T. Git handoff

Review the full working-tree diff before staging. These commands group the uncommitted changes by purpose.

```bash
git add -- apps/api/scripts/verify-worker-recovery.cjs apps/api/src/app.setup.ts apps/api/src/common/private-exception.filter.ts apps/api/src/config/runtime-environment.ts apps/api/src/health.controller.ts apps/api/src/health apps/api/src/jobs/background-worker.ts apps/api/src/main.ts apps/api/src/worker.ts apps/api/test/operational-metrics.test.cjs apps/api/test/runtime-environment.test.cjs compose.prod.yaml compose.monitoring.yaml infrastructure/monitoring infrastructure/nginx/nginx.conf.template infrastructure/verification/verify-monitoring-overlay.sh
git add -- compose.backup.yaml infrastructure/backup infrastructure/postgres infrastructure/recovery infrastructure/operations infrastructure/deployment/deploy.sh infrastructure/deployment/rollback.sh infrastructure/deployment/smoke-test.sh infrastructure/verification/start-recovery-fixtures.sh infrastructure/verification/verify-dependency-recovery.sh scripts/check-rollback-compatibility.cjs test/deployment-safety.test.cjs test/host-recovery.test.cjs
git add -- Dockerfile .github/workflows/ci.yml .github/workflows/release.yml .github/workflows/security.yml README.md docs/implementation/IMPLEMENTATION_ROADMAP.md docs/implementation/phase-12-cicd-and-release-management/19-verification-report.md docs/implementation/phase-13-monitoring-backups-and-reliability docs/production-readiness/11-deployment-runbook.md docs/production-readiness/12-production-release-checklist.md
```

The inventory below reflects the full Phase 13 worktree, including changes carried forward at entry.

### Modified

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

### Added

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
- `infrastructure/verification/start-recovery-fixtures.sh`
- `infrastructure/verification/verify-dependency-recovery.sh`
- `infrastructure/verification/verify-monitoring-overlay.sh`
- `test/host-recovery.test.cjs`

### Deleted

None.

## U. Final verdict

The local rehearsals establish encrypted recovery, monitoring, synthetic worker recovery and service restart on fresh local images. Recovery of a recorded immutable release after host reboot, deployment and rollback failure injection, and disposition of security findings remain open. Production restore evidence is kept in the signed recovery receipt. It has no dashboard time series.

`PHASE_13_LOCAL_COMPLETE`

## Phase 13A closeout

The [Phase 13A report](24-final-closeout-report.md) adds repeatable local HTTPS, runtime-failure and recorded-release checks, the updated worktree inventory, and the Phase 14 security handoff. This supersedes the earlier partial Phase 13 verdict with local completion. Hosted, staging and production acceptance retain their separate gates.
