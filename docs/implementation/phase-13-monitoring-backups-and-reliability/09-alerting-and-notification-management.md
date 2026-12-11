# Alerting and notification management

Rules cover API scrape failure, sustained 5xx rate, elevated latency, PostgreSQL availability and connection budget, Redis connectivity and persistence, worker availability and stale sampling, email and payment backlog, filesystem capacity and inodes, and verified backup freshness. The 5xx rule requires at least 40 requests in a five-minute measurement window. Disk alerts start at 75% warning and 90% critical. Backup freshness uses a 90-minute default and ten-minute confirmation window. Adjust the rule when changing the backup schedule and use approved thresholds based on clinic operating data.

Alertmanager groups by alert name and severity, waits 30 seconds for related alerts, repeats every four hours by default and sends resolved notifications. Use a bounded, scoped silence for maintenance and remove it after recovery. Operator access is loopback-only by design. Configure `CMS_ALERTMANAGER_CONFIG` with an approved HTTPS webhook and the mounted independent token. The version-controlled example uses a synthetic receiver hostname. Keep destinations and escalation ownership in protected operational configuration.

Alertmanager v0.28.1 configuration validation passed. A native Alertmanager instance delivered authenticated firing and resolved requests to a synthetic loopback webhook. Timing intervals were shortened for the fixture. No external destination or real notification recipient was used.

`promtool` v3.1.0 validated the scrape configuration and all 17 rules. Alert tests checked the API failure threshold, evaluation after recovery, and high- versus low-traffic server-error behavior. Run the loopback notification fixture with `python3 infrastructure/monitoring/verify-notifications.py /path/to/alertmanager`.
