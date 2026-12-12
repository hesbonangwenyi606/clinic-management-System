# Production infrastructure regression

The exact starting commit passed hosted production and operational configuration jobs, including Compose rendering, Prometheus rules and loopback Alertmanager delivery. The local release-manifest, deployment-safety and host-recovery tests passed 24 of 24. PostgreSQL identity separation, immutable audit protection and the signed backup prerequisite also passed in the fresh [recovery rehearsal](20-backup-and-restore-capacity.md).

Local `promtool check config prometheus.yml` passed with 17 rules. `promtool test rules alerts.test.yml` and `amtool check-config /etc/alertmanager/alertmanager.example.yml` also passed using the pinned Compose images and network-disabled fixtures. Source review confirmed that HTTP series use route templates and status classes, and worker series reduce job names to email, payments or unknown. Monitoring resource consumption, cardinality under workload and alert behavior during a medium backup remain to be measured.

The checked-in monitoring overlay passed all four milestones in 2m51s on a snapshot of the Phase 14 compiled API and worker. A local API image served as the Node/OpenSSL carrier for the mounted build output. The fixture verified Grafana authentication and dashboard provisioning, protected metrics with authenticated scraping, target failure and recovery, Prometheus restart, and unchanged API readiness with the monitoring services stopped. The pinned Alertmanager loopback receiver separately verified authenticated firing and recovery messages in 5.62 seconds. Fixture notification recipients were isolated from external services.

The stable local dependency and worker drill passed 11 milestones in 3m10s. Redis and PostgreSQL interruptions, readiness recovery, API termination and restart, stalled BullMQ work, payment deduplication, retry exhaustion, worker draining, and confidential-field suppression passed under controlled loopback provider failures. Earlier attempts stopped at the worker fixture and API restart while local build outputs were being replaced. The passing rerun used stable compiled artifacts.

To reproduce after an API build, use an approved local Docker engine and a compatible local Node/OpenSSL carrier:

```bash
bash infrastructure/verification/verify-dependency-recovery.sh
CMS_MONITOR_FIXTURE_API_IMAGE="$local_node_image" \
  bash infrastructure/verification/verify-monitoring-overlay.sh
```

Local output is at `/tmp/cms-phase14/release-dependency-recovery-stable.log` and `/tmp/cms-phase14/release-monitoring-final.log`. A single idle observation after monitoring stopped measured 78.8 MiB for API, 59.45 MiB for worker, 27.47 MiB for PostgreSQL and 5.47 MiB for Redis. Resource peaks and monitoring overhead still require representative workload measurement.

The [Phase 13A closeout](../phase-13-monitoring-backups-and-reliability/24-final-closeout-report.md) records the checked-in HTTPS launcher's historical 50 Chromium milestones, four Nginx edge checks, service restart and runtime failure drills. Those results are bound to the listed Phase 13 local image digests. See [frontend evidence](13-frontend-and-browser-verification.md) and [container security](04-container-security-remediation.md) for current browser and image evidence.

The checked-in launcher requires three local immutable references with the same source-revision label. Run this from the repository with the pinned fixture images and a local Docker engine:

```bash
bash infrastructure/verification/verify-https-release.sh "$api_digest_ref" "$web_digest_ref" "$migration_digest_ref"
```

The Compose fixture uses a unique project, loopback ports, test TLS, capture-only SMTP and simulated Daraja. A release runtime review still requires exact final image identities and runtime security disposition. Attestation-led publication and deployment, approval-gated rollback, public TLS, and actual host reboot require the [staging acceptance plan](25-staging-acceptance-checklist.md).
