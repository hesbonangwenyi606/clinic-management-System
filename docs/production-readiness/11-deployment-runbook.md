# Deployment and incident runbook

**Execution requires phase approval and the [release checklist](12-production-release-checklist.md).** The commands below refer to proposed release files and settings. The current `compose.yaml` remains the local profile. This audit made no changes to a server, database, certificate or provider account.

## Deployment handoff

Record the change ticket, time window in Africa/Nairobi, incident commander, release owner, clinician on call, database owner, privacy contact and finance contact. Record intended use, domain, host, image digests, previously accepted versions, approved schema changes and backup receipt. Plan communication, data-entry downtime procedure and stop criteria. A restricted synthetic environment uses a distinct domain such as `clinic-staging.example.com`, isolated database/volumes and identities, HTTPS and VPN or an approved identity-aware access gate. Disable payment provider and SMTP egress or point explicitly to an approved sink. Treat every user and fixture as synthetic.

### Host, network and DNS

1. Provision an approved supported Linux VPS with SSD, encrypted disks/snapshots, restricted administrative accounts and a documented patch window. Record its timer synchronization, filesystem usage and security baseline. Use public keys, disable direct root and password SSH, keep a recoverable management channel and test access before enforcing firewall rules.
2. Set cloud and host firewall rules allowing SSH from `<ADMIN_VPN_CIDR>` and TCP 80/443 as required by the ingress and certificate challenge. Use a dedicated internal interface or private VPC for an external PostgreSQL service. Keep app and Redis ports private. PostgreSQL stays unpublished unless the approved backup overlay binds it to host loopback. Inspect IPv4 and IPv6 rules and verify access from an approved external point using simple expected-port connectivity checks. In Docker, published ports may bypass some host firewall configurations. Verify effective rules and bind app upstreams to loopback with a host proxy. [Docker firewall behavior](https://docs.docker.com/engine/network/packet-filtering-firewalls/#docker-and-ufw).
3. Point A/AAAA records for `clinic.example.com` to the corresponding server addresses. Create AAAA only when IPv6 routing and firewall enforcement are verified. Provision an ACME certificate using the approved host package or DNS challenge. Enable renewal and perform a renewal dry run. Verify certificate hostname, chain, expiration and external redirect. Delay HSTS until HTTPS and certificate recovery are verified.
4. Install Docker Engine and the Compose plugin from the approved distribution/vendor channel, pin/test the platform versions and restrict Docker socket access. Verify `docker version`, `docker compose version` and installed engine restart policy. Set disk/log monitoring and ensure backups are written to separate storage. Use a controlled local or registry pull identity with read access to approved images.

### Configuration and services

1. Place secrets in the managed secret store or a root-readable per-service runtime credential file with restricted ACL. Review variable names against `.env.example`, `apps/api/src/app.setup.ts`, `apps/api/src/auth/auth.module.ts` and `apps/api/src/auth/auth.service.ts`. Build the browser image with `NEXT_PUBLIC_API_URL=/`. Set `CMS_WEB_ORIGIN=https://clinic.example.com` and verify the exact trusted proxy-hop count. Use unique signing keys per environment. Review real SMTP, sandbox Daraja and credentials as separate release decisions. Keep audit/security logging independent of secret files.
2. Place the approved `compose.production.yaml` in `<RELEASE_DIRECTORY>`. Reference immutable digests. Configure PostgreSQL on a private network with a dedicated volume, backup identity and separate app and migrator roles. Use health checks, explicit restart/stop grace and resource/log budgets. Allow the API precisely the privileges needed for schema use and permitted data operations. Keep bootstrap credentials in an isolated one-shot process. Validate quiet config and image scan attestation before bringing services up.
3. Configure Nginx `server_name clinic.example.com`, ACME challenge and HTTP-to-HTTPS redirect, correct TLS chain/settings and HTTP request/response timeouts. On host Nginx, proxy `/api/v1/` to `http://127.0.0.1:3001` with a `proxy_pass` URL without a path suffix so the API prefix is preserved. Proxy `/` to `http://127.0.0.1:3000`. Set `Host`, `X-Forwarded-Host`, `X-Forwarded-Proto` and `X-Forwarded-For` with trusted edge values. Use route-specific rate limits and measured body limits, account for shared IPs, preserve API no-store and use long TTL only on verified hashed static files. Redact proxy logs before exporting. Run `sudo nginx -t`, then reload following host procedures. Test trust boundary, redirects, headers and login cookies through the real edge. [Nginx proxy routing](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass).
4. Use `docker compose -f compose.production.yaml config --quiet` with approved per-service credentials available, then `docker compose -f compose.production.yaml pull`. Start private PostgreSQL or connect the approved managed instance. Confirm fresh/previous schema migration evidence and compatibility. For occupied environments, capture the approved pre-migration backup identifier/LSN and its verified remote storage location, and confirm operator-approved write pause if needed. Run only the reviewed migration job, for example `docker compose -f compose.production.yaml run --rm migrate` after that job is decoupled from seed. Abort on failed migration to preserve the incident state for analysis.
5. For a first install, provision the designated admin through the separately approved one-shot workflow. Verify identity, required MFA and first login, protect emergency access and remove bootstrap secrets from the deployment system. Confirm routine redeploy cannot create new administrators. Start the release using `docker compose -f compose.production.yaml up -d --wait api web` after health checks exist. Verify both application images, permission boundaries and clean startup. Keep feature flags or strict allowlists for departments and integrations not yet accepted.

### Post-deploy proof

- Test HTTPS and authenticated cookie round trip, deny unknown origins on mutating browser requests, verify unauthenticated responses and `Cache-Control: no-store` on the API. Compare public edge health to internal API liveness and database readiness (`/api/v1/health/live`, `/api/v1/health/ready`). Record non-sensitive output and expected failure codes.
- Verify external availability, TLS renewal, resource use, backup watermark and paging. Confirm logs mask cookies, identifiers and submitted data. Run the approved synthetic role/workflow smoke from [testing](07-testing-and-verification.md) in an isolated environment. Use only explicitly approved minimal non-mutating checks on a live real-data system. Monitor first-shift health and verify clinic staff can switch to approved downtime procedures if needed.
- Document deployment window and migration results, switched image digest, observed errors/latency, receipt references, approval decisions and out-of-scope departments. Stop promotion if any mandatory gate is open. Alerts and synthetic environments must be distinct from clinical operating alerts.

Record the approved deploy manifest and non-sensitive statuses. Set the real domain in the operator environment before running the external checks.

```bash
CMS_RELEASE_ORIGIN=https://clinic.example.com
curl --fail --silent --show-error "$CMS_RELEASE_ORIGIN/api/v1/health/live"
curl --fail --silent --show-error "$CMS_RELEASE_ORIGIN/api/v1/health/ready"
curl --silent --show-error --output /dev/null --write-out '%{http_code}\n' "$CMS_RELEASE_ORIGIN/api/v1/auth/me"
docker compose -f compose.production.yaml ps
```

Liveness and readiness remain public minimal health responses; readiness checks PostgreSQL with a bounded response time and no private exception details. `/api/v1/health/metrics` requires the dedicated bearer token and returns `404` when unauthorized. Test it only from the private monitoring path and never put the token in shell history, URLs or logs. Execute actual cookie checks in a restricted browser session without placing credentials on the command line.

## Observability and backups

The Phase 13 Compose overlay adds private Prometheus, Grafana, Alertmanager, host metrics, and restricted PostgreSQL and Redis collectors. Prometheus and Grafana use a dedicated bridge for loopback administrator access. Confirm that their published ports and Alertmanager's port bind to loopback. The optional backup overlay makes PostgreSQL reachable on host loopback by the dedicated backup service. Configure overlays consistently for deployment and boot, and verify that the public edge rejects metrics traffic. Use only synthetic alerts to exercise test receivers.

Follow the [Phase 13 runbooks](../implementation/phase-13-monitoring-backups-and-reliability/18-operational-runbooks-and-incident-management.md), [backup guide](../implementation/phase-13-monitoring-backups-and-reliability/11-postgresql-backup-automation.md) and [release startup guide](../implementation/phase-13-monitoring-backups-and-reliability/17-host-reboot-and-service-recovery.md). Keep database recovery keys in separate custody. Confirm publish/delete permissions, backup and restore drill evidence, clinical downtime ownership, and incident routing before activating a production schedule.

## Incident procedures

| Symptom | First response | Recovery verification and escalation |
|---|---|---|
| Edge/TLS outage | Confirm via independent probe, inspect firewall/DNS/cert renewal and `nginx -t`. Narrow to failed upstream or certificate. | Roll back the edge configuration if suitable, verify hostname/chain/same-origin cookies and escalate certificate issuance or DNS faults to host owner. |
| API unavailable or slow | Inspect liveness/readiness and application process, CPU/memory/disk and connection/lock metrics. Suspend expensive exports if a supported feature gate exists. | Confirm normal latency and integrity through staging smoke and read-only production probes. If DB is unhealthy, avoid restart loops and escalate to DBA and front desk downtime owner. |
| DB outage, volume loss or unintended deletion | Isolate faults, pause writes with approval, preserve logs and recovery points. Determine latest validated point before incident and estimate lost writes. | Recover to a new private database or host. Verify recovery point, records, clinical transactions, payment reconciliation, role permissions and backups before approved traffic reopen. Do not overwrite recoverable evidence. |
| Failed deployment or migration | Halt promotion, preserve error and migration state, check app/schema compatibility and reachability. | Restore previous image only when compatible. For schema recovery use DBA-approved forward fix or independently verified recovery with approved lost-write reconciliation. Do not automate rollback SQL or assume image rollback reverses schema changes. |
| Backup failure or disk pressure | Inspect oldest/newest usable copies, local free space, job and destination credentials. Avoid deleting the sole usable copy. | Confirm new off-site copy, verify checksums and arrange isolated restore. Freeze risky data changes if the approved recovery window is exceeded. |
| Suspected privacy incident or privileged compromise | Preserve redacted evidence, isolate affected routes/credentials, revoke sessions as approved, call incident commander and privacy lead. | Establish scope and affected records, rotate relevant keys, test authorizations and record decision/notification timeline with the privacy lead. |
| Payment or reconciliation discrepancy | Suspend affected payment path, retain internal and provider evidence under restricted access, notify finance and clinical operations. | Independently reconcile the settlement and use approved adjustment workflow. Verify duplicate, delayed and failed settlement handling using simulation before re-enabling. |
| Clinical workflow inconsistency | Move impacted department to downtime procedure, preserve affected record history, notify clinical lead. | Qualified staff review the correction, trace amendment/audit evidence and authorize reopening after proof of safe workflows. |

## Phase 11 deployment procedure

Follow the [Phase 11 installation, release and rollback runbook](../implementation/phase-11-production-infrastructure/20-deployment-and-rollback-runbook.md) for the repository's production Compose definition, certificate bootstrap and restricted database roles. The procedures above remain the original audit recommendations. The Phase 11 runbook supplies implementation-specific commands and verification boundaries.

## Phase 12 release tooling

Phase 12 adds [CI and release workflow documentation](../implementation/phase-12-cicd-and-release-management/PHASE_12_COMPLETION_REPORT.md), immutable-manifest validation and the deployment/rollback scripts under `infrastructure/deployment/`. Use only a reviewed, trusted release manifest. The scripts are not activated against a host until backup readiness, server identity, environment approvals and rollback compatibility checks are configured. The current Phase 12 implementation report records incomplete provenance and verification gates; this section does not authorize staging or production deployment.

## Phase 14 evidence handoff

Use the [current staging checklist](../implementation/phase-14-comprehensive-verification/25-staging-acceptance-checklist.md) before planning the first restricted deployment. Record exact artifact identities, auth and TLS checks, backup custody, observed recovery and controlled rollback.
