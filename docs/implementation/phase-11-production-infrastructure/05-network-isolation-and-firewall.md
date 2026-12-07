# Network isolation and firewall

The standalone Compose definition publishes TCP 80 and 443 from Nginx. API, Next.js, PostgreSQL and Redis ports remain container network addresses. The worker opens no HTTP listener, and status inspection runs through `docker compose exec worker node dist/jobs/status.js`.

Choose a non-overlapping private `CMS_EDGE_SUBNET` and assign the static `CMS_NGINX_EDGE_IP` within that subnet. API proxy trust is limited to that immediate peer. The data and migration bridges are internal and have different memberships. API and worker egress uses the integrations bridge. SMTP and provider allowlisting, where required, belongs to the deployment firewall and approved integration configuration.

Inspect resolved service ports with Compose and actual listeners with `ss -lnt` and `docker compose ps`. Probe Nginx and web to confirm they cannot resolve or reach the database or Redis. Review the host packet filter and Docker forwarding rules before going live. Keep SSH authorization in the host firewall. Docker bridge topology provides an application boundary under a trusted Docker host.

## Reproducible probes

Apply `infrastructure/verification/compose.https-fixtures.yaml` only to a disposable project with a verified PostgreSQL name ending in `_test`. The overlay publishes the synthetic SMTP inbox and simulator on loopback and isolates API and worker integration egress. Use the base production Compose file for deployment.

After the browser suite, run `infrastructure/verification/verify-edge.sh` with `CMS_TEST_DATABASE=true`, the synthetic `CMS_PROD_DATABASE` and `CMS_PROD_ORIGIN`, `CMS_VERIFY_CA_FILE`, and `CMS_VERIFY_COMPOSE` pointing to an executable wrapper that supplies the disposable project's exact Compose files, configuration and project name. The default test ports are 4880 for redirect and 4443 for TLS. The script verifies redirect, TLS trust and unknown host rejection, browser security headers, origin rejection, distributed throttling behind forged headers, absent private publications, and rejected TCP connections from both Nginx and the web container to PostgreSQL and Redis.
