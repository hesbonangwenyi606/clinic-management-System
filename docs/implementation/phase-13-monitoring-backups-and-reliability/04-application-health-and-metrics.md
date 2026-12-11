# Application health and metrics

`/api/v1/health/live` remains process liveness. `/api/v1/health/ready` checks PostgreSQL and returns the existing generic 503 response after 2.5 seconds. Concurrent probes share one query and timeout result. A timed-out query remains the single in-flight operation until Prisma settles it. This avoids opening additional connections during loss of connectivity. Redis degradation is reported separately so PostgreSQL-backed operations can continue where safe.

`/api/v1/health/metrics` is available to private Prometheus only. The app checks a mounted bearer secret using constant-time comparison. Nginx rejects the public metrics route, including case variants and a trailing slash. The metrics endpoint remains disabled when Compose starts without the optional overlay. Request totals, active requests, duration buckets, uptime, RSS, sampled event loop delay, authentication throttles, and database readiness failures are exported. HTTP labels use registered Express route templates, method and status class. Release information uses a validated Git revision.

Focused compiled tests verified token rejection and matching, route labels with a confidential path canary, shared readiness probes, generic timeout output and subsequent recovery. General Prisma operation failure and transaction conflict counters were deferred. Database deadlocks are reported separately through PostgreSQL metrics.

The compiled API exposition passed `promtool check metrics` with synthetic configuration.
