# Production startup validation

Both backend entrypoints load explicitly configured secret files before establishing database or Redis connections. Configuration failures identify the field and never include its value or file path. Files must be regular, at most 8 KiB, readable by their process owner and inaccessible to other users. A configured file and a direct value for the same secret are rejected. One terminal line ending is removed. SMTP username and password files may be empty together for an approved unauthenticated TLS relay.

| Field                                                                   | Strict production policy                                                                                                                            |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                              | Standalone Compose sets production. Production entrypoints avoid local dotenv loading.                                                              |
| `APP_PUBLIC_URL`, `CMS_WEB_ORIGIN`                                      | One identical canonical HTTPS origin with a hostname.                                                                                               |
| `CMS_TRUST_PROXY_HOPS`, `CMS_TRUST_PROXY_ADDRESS`                       | One hop and the exact configured Nginx IPv4 address in the API.                                                                                     |
| `DATABASE_URL_FILE`, `CMS_EXPECTED_DATABASE`                            | Protected URL for the named dedicated PostgreSQL database, public schema and the process-specific login. Test database suffix is rejected.          |
| `CMS_REDIS_URL_FILE`, `CMS_REDIS_NAMESPACE`                             | Protected authenticated Redis URL and a valid stable namespace. Redis connectivity is separate from configuration validity.                         |
| `JWT_SECRET_FILE`, `CMS_MFA_KEY_FILE`, `CMS_AUTH_EMAIL_OUTBOX_KEY_FILE` | Independent protected values. JWT requires at least 32 bytes. Both encryption keys require 64 hex characters. The worker receives the outbox key.   |
| SMTP                                                                    | Configured sender, TLS transport, and protected paired SMTP credentials when used. Local capture and known Mailpit/loopback hostnames are rejected. |
| Workers, pools and session                                              | Background jobs enabled. Existing interval, pool, Redis deadline and session idle bounds are validated.                                             |
| Provider and synthetic settings                                         | M-Pesa explicitly disabled, real credentials absent, bootstrap password absent and synthetic test keys absent.                                      |

The Prisma runtime probe validates the actual login, denies role memberships, ownership, unrestricted role flags and schema/database CREATE, and rejects audit rewrite privileges. Direct grants to update User IDs are rejected because the existing audit actor foreign key cascades that update. The probe retains existing database startup checks and worker shutdown ordering.

Synthetic verification runs require the test-only overlay and disposable database targets. Strict production configuration is exercised independently. Credentials used to validate configuration are disposable and local.
