# Distributed rate limiting

The Nest global throttler keeps the existing default ceiling of 100 per minute. Route overrides and account-purpose limits still apply. The atomic Redis script uses server time and a sliding sorted set. It expires both hit and block keys and bounds the hit set to the configured limit. Cardinality across distinct identities depends on request volume within the TTL and the Redis memory cap.

Keys use a JWT-secret HMAC over the route or account-purpose tracker. Account trackers normalize case and surrounding whitespace. All API replicas must share the secret and namespace. Express uses the existing `CMS_TRUST_PROXY_HOPS` setting, default zero. Configure the hop count only for a fixed trusted path that strips client-supplied forwarding headers.

Auth mutations other than logout and M-Pesa POST routes return a bounded 503 if Redis enforcement fails. Established session reads and other regular routes use the existing process-local throttler as a degraded fallback. Development without background jobs can run with local throttling when Redis is absent from configuration. Production startup requires Redis configuration.

The synthetic two-instance harness is `apps/api/scripts/verify-distributed-limits.cjs`. It requires a loopback `_test` database, test mode, disabled M-Pesa, and a loopback isolated Redis. It creates its own key namespace and optionally accepts an absolute pause/resume helper through `CMS_TEST_REDIS_CONTROL`.
