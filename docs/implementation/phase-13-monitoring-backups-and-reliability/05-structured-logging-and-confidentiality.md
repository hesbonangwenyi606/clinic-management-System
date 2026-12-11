# Structured logging and confidentiality

Production API and worker processes use Nest's JSON ConsoleLogger with service, environment and a validated release revision supplied by deployment. Exception logs carry status and server-generated request ID where available. The production logger suppresses unexpected error objects and stacks. Worker logs use fixed event names and server-generated correlation IDs. The encrypted email outbox already persists a server-generated correlation ID for delivery processing.

Nginx emits JSON with timestamp, edge and upstream request IDs, status and duration. Its access log format excludes URLs, client addresses, request headers and bodies. PostgreSQL statement and bind parameter logging remains restricted. Redis error messages, SMTP and payment payloads and raw Prisma errors are excluded from operational diagnostics. The operational log and database-enforced audit trail have separate roles.

The pre-existing local Docker log driver retains up to three 10 MB files per production container. Smaller new collectors keep two 5 MB files. Disk alerting protects bounded logs and persistent workloads. These byte caps imply a variable time window based on log volume. Collect only relevant entries to an approved restricted incident archive. No changes delete audit or clinical records.

The compiled operational logger test used a synthetic secret and clinical canary. Existing request diagnostics tests exercised repeated authorization denial limits and private exception rendering. Pinned Nginx 1.30.7 on isolated loopback HTTPS returned 404 for normal and mixed-case metrics routes and kept synthetic bearer and query canaries out of the structured access log. Phase 13A added provider, database and preflight canary checks. During PostgreSQL loss, a Prisma-backed callback produced a generic HTTP 500 without logging the injected clinical fields, callback token or database password.

See the [Phase 13A verification register](21-verification-report.md#phase-13a-closeout-evidence) for the observed PostgreSQL, Redis, SMTP, Daraja, backup and deployment cases.
