# Infrastructure and DevOps

Docker and Compose provide a workable local baseline. A release topology, artifact pipeline and recovery controls still need to be established. Repository evidence is recorded below. Host firewall, private networking, disk encryption, DNS, TLS renewal, repository settings and actual operational coverage require environment evidence.

```mermaid
flowchart LR
  B[Browser] -->|localhost 3000| W[Next.js container]
  B -->|localhost 3001| A[NestJS container]
  A --> P[(PostgreSQL container)]
  M[Initialize container] -->|migrate and seed| P
  P --- D[(Named volume)]
```

```mermaid
flowchart LR
  U[Authorized browser] -->|HTTPS| N[Nginx]
  N -->|Web and public assets| W[Next.js]
  N -->|API v1| A[NestJS]
  A -->|Restricted app role| P[(Private PostgreSQL)]
  M[Approved migration job] -->|Migration role| P
  P --> B[(Encrypted off-site backups)]
  N --> O[Availability and alerting]
  A --> O
  A -. evaluated later .-> Q[Worker and Redis if justified]
```

| Component | Repository and first-release decision |
|---|---|
| Next.js, NestJS, Prisma | Implemented. Use the existing modular monolith and separate web/API images on one VPS. Build the browser API target as `/` using `apps/web/src/lib/api.ts:1–20` and validate the resulting browser requests. The API exposes `/api/v1` at `apps/api/src/app.setup.ts:8–13`. |
| PostgreSQL | PostgreSQL 16 is configured with a named volume and localhost publish (`compose.yaml:2–16`). Use a private database network, separate runtime, migration and backup roles and a dedicated volume. Managed PostgreSQL with independently verified backup/restore can satisfy the same design. |
| Docker, Compose | Multi-stage images with Node non-root runtime and npm lock install exist (`Dockerfile:1–41`). Keep Compose for one host. Place validated production settings in `compose.production.yaml`, or use a standalone production file to avoid inherited local port bindings. |
| Nginx, TLS | No tracked ingress or certificate configuration in the infrastructure inventory. Use host Nginx on a single VPS with its application upstreams bound to loopback. If ingress is containerized, use private upstream DNS names without published internal ports. Verify certificates and automated renewal. |
| Redis, BullMQ | No tracked service, dependency or worker bootstrap in `compose.yaml:1–52`, `apps/api/package.json:19–45` or `apps/api/src/app.module.ts:15–32`. Defer unless shared rate limits or durable background work are required. Keep database invariants in PostgreSQL. |
| GitHub Actions and GHCR | CI exists. Add immutable artifact promotion through a registry such as GHCR, pinned by digest, with staging and production environments. Hosted-workflow history and settings are unverified. |
| Observability | Liveness/readiness and basic logs exist. Add redacted structural logging, an external HTTPS availability check, host/database telemetry and alert routing before real data. Use existing provider metrics where sufficient. |
| Object storage | Defer until a clinical-document requirement exists. Use private encrypted storage with authorization at retrieval, short expiry, malware screening, tenancy scope and audited access. |

## Infrastructure findings

| ID | Agent / subsystem | Source and current implementation | Limitation and impact | Remediation, dependency and acceptance | Severity / effort / status |
|---|---|---|---|---|---|
| OPS-01 | 6 / release ingress | `compose.yaml:1–52`, `README.md:117–122`, `Dockerfile:11–13`, `apps/api/src/app.setup.ts:5–18`. Local bindings, cookie-compatible origins and trusted-proxy setting exist. Tracked infrastructure inventory contains one Compose file and no edge configuration. | Local settings supply no production TLS, network segmentation, application health gates, restart policy or resource controls. A misconfigured edge can expose data, break cookies or collapse client identification into one IP. | Platform owner provisions the host and DNS, adds production topology and validates HTTPS/renewal, correct forwarded client identity, private ports, liveness/readiness, restart and resource behavior from internal and external probes. Requires domain, host and deployment authority. | P0 / 1–2 days / VERIFIED_PARTIAL |
| OPS-02 | 12 / recovery | `scripts/database-backup.cjs:14–29`, `compose.yaml:10–11`, `README.md:173,181`. A custom-format dump, archive listing and destructive test-restore helper exist. | Repository automation for encrypted off-site copies, retention, freshness alerts, PITR and witnessed recovery was absent from `scripts/`, `.github/workflows/` and Compose. Target environment recovery remains unverified. | Platform and database owners approve RPO/RTO and retention, configure independent encrypted backup, conduct an authorized clean-host restore and measure data loss and elapsed recovery. Requires storage, separate credentials and approved drill environment. | P0 / 1–3 days / VERIFIED_PARTIAL |
| OPS-03 | 6 / database identity and bootstrap | `compose.yaml:4–7,17–35` configures `cms` as initial database role and injects the same URL and `.env` into migration and the API. `apps/api/scripts/initialize.cjs:1–5` always pairs migrate and seed. `apps/api/prisma/seed.ts:9–31` upserts a super-admin by configured email with an empty update. | PostgreSQL initialization role is privileged and the runtime receives provisioning credentials. A changed bootstrap address may provision another privileged principal and an existing principal is not validated by the seed upsert. [PostgreSQL official image initialization](https://hub.docker.com/_/postgres#postgres_user). | Separate app, migrator, backup and administrator privileges, split migrations from one-time administrator provisioning, isolate secrets, enforce approved MFA and rotate bootstrap credentials. Acceptance includes DB denial of app DDL and audit-row deletion, a repeat deployment without bootstrap secrets and independent review of privileged accounts. Requires OPS-01 design and auth phase. | P1 / 1–2 days / VERIFIED_DEFECTIVE |
| OPS-04 | 10 / CI and release supply chain | `.github/workflows/ci.yml:2–32` runs npm ci, Prisma generate/deploy, builds, typecheck, unit and integration on disposable PostgreSQL. `package.json:9–14` exposes build, typecheck and test. | Sole tracked workflow has no lint/format, browser E2E, scan, immutable image packaging, staging/production promotion, explicit permissions or production deployment gate. Action versions are floating major tags. Hosted branch rules and job outcomes are unverified. | Pin action SHAs, set minimal permissions, add effective static checks and dependency/secret/image scanning, publish immutable images, enforce branch protection and environment approval, validate staged rollout and functional rollback. Requires accounts, GHCR policy and OPS-01/02. Acceptance is a green protected PR and an exercised staging release with image provenance. | P1 / 2–4 days / VERIFIED_PARTIAL |
| OPS-05 | 12 / telemetry and reliability | `apps/api/src/health.controller.ts:5–12`, `apps/api/src/main.ts:16–19`, `apps/api/src/prisma/prisma.service.ts:5–11`, `apps/api/src/auth/auth.service.ts:36–38`. DB readiness, Nest shutdown hooks, Prisma disconnect and selected diagnostics exist. | Compose has a DB probe but no app probes (`compose.yaml:12–16,28–50`). Source has no unified request correlation, metrics, redaction policy or monitored alerts. Signal/draining behavior through the npm entrypoint and host alert delivery are unverified. | Add API readiness/web probes, confirm termination/drain, add redacted request, latency and dependency metrics, add independent uptime/cert/backup/error monitors. Acceptance is induced failure, observed alerts and recovery with logs containing no test secrets, patient identifiers or payloads. Requires approved destinations and OPS-01. | P1 / 1–2 days / VERIFIED_PARTIAL |
| OPS-06 | 6 / image packaging | `Dockerfile:15–41`, `.dockerignore:1–11`. API prunes dev dependencies; web copies the full build dependency tree and workspace. Base tags are mutable. | Larger runtime surface and less reproducible artifact provenance. No scan attestation in the current CI. | Evaluate Next standalone output, minimal copying, digest pinning, locked base refresh and SBOM. Confirm dependency/runtime resolution, generate image size and scan reports and exercise each target. Depends on OPS-04. | P2 / 0.5–1.5 days / VERIFIED_PARTIAL |

## Ingress and rollout requirements

- Route `/api/v1/` to the API preserving the full path. Set `CMS_WEB_ORIGIN` to the exact HTTPS origin and configure `CMS_TRUST_PROXY_HOPS` for the measured proxy topology. Overwrite forwarded client IP, protocol and host headers at the only public edge. Test the edge interpretation and app logs without exposing secrets.
- Keep HTTPS secure cookies and browser credentials working on the same host. Add HSTS after HTTPS is verified, test the existing CSP against assets and tighten as tracked work. Reject oversized requests, choose limits using the largest explicitly supported request, and use route-specific short authentication limits. Validate shared-IP clinics. Apply compression selectively and cache only known immutable static assets. Keep API responses `no-store` and avoid logging full paths or queries containing identifiers. Existing workspaces use HTTP requests and polling. SSE/WS proxy requirements apply only if that transport is introduced.
- Publish only Nginx ports 80 and 443 and restrict management SSH. On a single host with host Nginx, bind app upstreams to loopback and leave PostgreSQL unpublished. Set application health checks, stop grace, restart policy, log rotation and tested disk quotas/resource budget. Inject environment by component and use only isolated sandbox/sink settings in staging.
- PR checks should produce artifacts and authorized reviewers should promote the same web/API/migration image digests to staging and production. Use production deployment concurrency without cancellation mid-migration, repository/environment approval, low-scope credentials, pinned SSH host key or short-lived identity and auditable notifications. Keep runtime/database credentials out of CI outputs.
- Run compatibility checks against empty and previous-release disposable databases in CI, then stage on synthetic data. Capture backup reference and restore proof before a production migration. Use expand/contract schema changes with separate approval for contract steps. Promote after staging smoke and read/write workflow verification. Roll application images back only while old code remains compatible; recover schema faults through an approved forward fix or point-in-time recovery with explicit data-loss and reopening decisions.

See the [deployment and incident runbook](11-deployment-runbook.md) and [performance plan](06-performance-and-scalability.md).

## Infrastructure baseline checks

The sanitized Compose structure check passed with Docker Compose 5.6.1:

```bash
POSTGRES_PASSWORD=audit-placeholder docker compose --env-file .env.example config --no-env-resolution --quiet
```

Omitting `--no-env-resolution` with the same placeholder reached the service `env_file` check and failed because `.env` was absent, which is expected for this clean checkout. Service environment injection and running container health were therefore unverified. Docker socket access required escalation. Inventory revealed no running clinic services suitable for this audit. No database/container was started or modified.

A local image build was started with Buildx 0.38.1 and npm/Prisma/build stages from the original Dockerfile. The targets and settings used were:

```bash
docker buildx bake --file - api web migrate <<'JSON'
{"target":{"api":{"context":".","target":"api","tags":["cms-audit-api:local"],"output":["type=docker"]},"web":{"context":".","target":"web","tags":["cms-audit-web:local"],"output":["type=docker"],"args":{"NEXT_PUBLIC_API_URL":"/"}},"migrate":{"context":".","target":"migrate","tags":["cms-audit-migrate:local"],"output":["type=docker"]}}}
JSON
```

Base image metadata resolved. After roughly eight minutes, the build was canceled during initialization of the shared build stage (exit `130`, `context canceled`) following slow base-layer downloads. It did not complete the Dockerfile application build or export any of the three requested images. Image verification remains **NOT_VERIFIED**. A dedicated container scanner was unavailable in the environment.
