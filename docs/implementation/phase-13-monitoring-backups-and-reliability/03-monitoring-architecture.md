# Monitoring architecture

The optional `compose.monitoring.yaml` overlay runs Prometheus, Grafana, Alertmanager, Node Exporter and two collectors using the existing PostgreSQL and Redis images. The collectors publish allowlisted numeric metrics through a shared textfile directory. Their network access is limited to the private data network. Prometheus scrapes API metrics on the private edge network and worker metrics on the observability network. Prometheus and Grafana share a management bridge that allows Docker to publish their loopback ports. Alertmanager uses a separate notifications bridge for the approved receiver and its loopback port. Access the management ports through SSH forwarding. The overlay disables Grafana anonymous access and sign-up.

| Service                         | Memory limit | CPU limit |
| ------------------------------- | -----------: | --------: |
| Prometheus                      |      384 MiB |      0.50 |
| Grafana                         |      256 MiB |      0.50 |
| Alertmanager                    |      128 MiB |      0.25 |
| Node Exporter                   |       64 MiB |      0.15 |
| PostgreSQL and Redis collectors |  64 MiB each | 0.15 each |

Prometheus retains up to 15 days and uses a 2 GB retention target. Head blocks, the WAL and compaction require extra disk headroom. Monitoring image tags are paired with verified upstream manifest digests. Database and Redis collector images reuse the production image digests. Loss of the monitoring stack leaves application service and backup scheduling independent. Complete server loss requires an approved off-host availability check.

Trivy 0.76.2 scanned the monitoring images using its database updated on 2026-12-10. The first mirror timed out. A bounded retry against the public ECR mirror completed in 3 minutes 31 seconds. Counts represent scanner findings across targets and require release triage.

The initial Grafana 11.4.0 scan found an unsupported Alpine 3.20.3 base. The overlay now pins Grafana 12.4.17 to the digest resolved from the Grafana Docker Hub repository. Grafana 12.4 is the oldest release line under patch support and is supported through 2027-05-24. An offline scan of the new pin used the same database, took 1 minute 21 seconds, and confirmed Alpine 3.24.4 without an unsupported-base warning. The Alpine 3.24 main repository is supported through 2028-06-01. [Grafana support policy](https://grafana.com/docs/grafana/latest/upgrade-guide/when-to-upgrade/) · [12.4.17 release](https://github.com/grafana/grafana/releases/tag/v12.4.17) · [Alpine support policy](https://www.alpinelinux.org/releases/)

| Image                         | High | Critical |
| ----------------------------- | ---: | -------: |
| Prometheus                    |  110 |        4 |
| Alertmanager                  |   95 |        2 |
| Node Exporter                 |   50 |        1 |
| Grafana 11.4.0 (original pin) |  147 |        9 |
| Grafana 12.4.17 (current pin) |   10 |        0 |
