# Production architecture

Deploy one clinic per Compose project. The domain resolves to a Linux host running the chosen release images. Nginx accepts application traffic on ports 80 and 443 and forwards web routes to Next.js and API routes to NestJS. The BullMQ worker reuses the API image and starts its own process entry point.

| Network      | Members                          | Purpose                                                             |
| ------------ | -------------------------------- | ------------------------------------------------------------------- |
| ingress      | Nginx                            | Host HTTP and HTTPS port publication                                |
| edge         | Nginx, web, API                  | Private proxy upstream traffic                                      |
| data         | API, worker, PostgreSQL, Redis   | Private runtime database and coordination traffic                   |
| migrations   | PostgreSQL, migration, bootstrap | One-shot schema and initial administrator operations                |
| integrations | API, worker                      | Outbound authenticated SMTP or separately approved provider traffic |

The edge, data and migrations bridges are internal. Attach the integrations network as the default gateway for API and worker. PostgreSQL is the authoritative store for application records and pending work. Redis coordinates rate limits and background jobs. The database and Redis each have a project-scoped persistent volume. The migration and bootstrap services use explicit Compose profiles.

Choose distinct origins, volumes, bridges, database credentials, Redis credentials, keys, administrators and logs for each deployment. Docker network boundaries limit ordinary service reachability. Host administration and Docker control remain privileged operations.
