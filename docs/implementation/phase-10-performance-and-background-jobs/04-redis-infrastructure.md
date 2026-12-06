# Redis infrastructure

The API workspace pins `ioredis` at `6.1.1` and BullMQ at `6.7.12`. The worker uses BullMQ directly inside a Nest application context. Both processes use the same namespace and PostgreSQL schema. Redis holds rate-limit state, queue metadata and empty scheduled job payloads.

| Setting                        | Requirements and default                                                                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CMS_REDIS_URL`                | `redis://` or `rediss://`, optionally including ACL username and password. Percent-encode credentials outside Compose. Redis database indices 0–15 are accepted.                  |
| `CMS_REDIS_NAMESPACE`          | Lowercase environment identifier, 3–48 characters, using letters, digits, hyphen and underscore. Use a stable value across replicas and a distinct one for each test environment. |
| `CMS_REDIS_CONNECT_TIMEOUT_MS` | 1,000 ms by default, range 100–5,000.                                                                                                                                             |
| `CMS_REDIS_COMMAND_TIMEOUT_MS` | 500 ms by default, range 100–3,000. Applies to HTTP and producer clients.                                                                                                         |
| `CMS_BACKGROUND_JOBS`          | Set to `true` on workers and on APIs that persist mail work. The production API requires it and requires a valid Redis configuration.                                             |

The HTTP limiter and scheduling producer each use bounded commands, one retry per request and offline queuing disabled. The BullMQ worker connection allows blocking operations and reconnects until shutdown. Reconnect backoff increases by 150 ms per attempt up to 3 seconds. Startup configuration validation and network readiness are separate checks.

Keys use the `<namespace>:limit` and `<namespace>:jobs` prefixes. The queues and limiter share the Redis instance, failure domain and memory ceiling. The base Compose stack uses a digest-pinned Redis 8.4.4 Alpine image, required password, append-only persistence with one-second fsync, 128 MiB `maxmemory`, `noeviction`, and a 384 MiB container limit. A persistent volume holds the AOF. Use a separate capacity review before raising worker throughput or scaling API replicas. PostgreSQL stores durable mail and reconciliation state independently of queue retention.

Redis configuration, application keys and package advisories are separate from release readiness. See the verification and dependency audit results for the checked revision and environment.
