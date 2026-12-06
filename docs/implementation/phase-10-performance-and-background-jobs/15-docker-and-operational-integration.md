# Docker and operations

The base stack runs `web`, `api`, `worker`, `db`, `redis` and `migrate`. The API, worker and web images run as user `node`. The worker changes the startup command on the API image target. PostgreSQL and Redis have named volumes and no host port publication in the base stack. The test-only host overlay publishes both to loopback. The Mailpit overlay publishes the local capture UI and SMTP socket to loopback.

Use `docker compose up --build -d` with a configured local runtime environment. Add `-f compose.yaml -f compose.mail.yaml` for Mailpit. The normal migration service waits for healthy PostgreSQL, applies schema migrations, then runs the existing administrator bootstrap seed. The web build uses `NEXT_PUBLIC_API_URL` for the browser-visible endpoint. The API and worker can start with temporarily unavailable Redis so service recovery does not require restarting the API.

For disposable verification, set `CMS_RUNTIME_ENV_FILE` to an isolated synthetic env file and `CMS_POSTGRES_DATABASE` to a unique name ending in `_test` in the Compose interpolation environment. Use a unique Compose project and Redis namespace. Confirm the database name using a live PostgreSQL query before migration or seeding. Use the base stack and mail overlay plus loopback-specific overrides for host/browser test ports.

| Signal                  | Command or path                                       | Meaning                                                                                |
| ----------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| API liveness            | `GET /api/v1/health/live`                             | HTTP process responds.                                                                 |
| Database readiness      | `GET /api/v1/health/ready`                            | API can execute a database probe.                                                      |
| Redis readiness         | `docker compose ps redis`                             | An authenticated Redis ping succeeded.                                                 |
| Queue and worker counts | `docker compose exec worker node dist/jobs/status.js` | Internal Redis availability, queue counts and registered worker clients.               |
| Job failure             | Worker log and queue failed count                     | Inspect sanitized event correlation and domain state before deciding whether to retry. |

Redis-dependent authentication and payment operations have their own failure behavior. Status reporting uses commands on the internal network and exposes no job payloads. Monitor process health and age of durable pending work in addition to queue counts during operational acceptance.

## Reproduce isolated checks

Create a temporary env file with synthetic bootstrap credentials, independent random `JWT_SECRET`, `CMS_MFA_KEY` and `CMS_AUTH_EMAIL_OUTBOX_KEY`, a unique `CMS_REDIS_NAMESPACE`, and URL-safe PostgreSQL and Redis passwords. Set `CMS_RUNTIME_ENV_FILE` to its absolute path, `CMS_POSTGRES_DATABASE` to the disposable database, and `CMS_TEST_DATABASE=true`. Set the web, API and Mailpit ports to free loopback values. For host access to this disposable stack, add `-f compose.host.yaml` and use the matching `POSTGRES_PORT` and `REDIS_PORT`. Do not reuse an existing Compose project, database, or volume.

```sh
docker compose --env-file "$runtime_env" -p "$test_project" \
  -f compose.yaml -f compose.mail.yaml -f compose.host.yaml \
  -f "$browser_overlay" config --quiet

docker compose --env-file "$runtime_env" -p "$test_project" \
  -f compose.yaml -f compose.mail.yaml -f compose.host.yaml \
  -f "$browser_overlay" up -d --wait db redis mailpit daraja-fixture
```

Use a test-only Compose overlay to add a `daraja-fixture` service with the pinned Node image. Mount `apps/api/scripts/daraja-browser-fixture.cjs` read-only in the fixture, API and worker. In the fixture, run the script as the command with `NODE_ENV=test`, `CMS_TEST_DATABASE=true`, `CMS_TEST_DARAJA_CONTAINER=true`, an explicitly named disposable database URL, and `CMS_TEST_DARAJA_FIXTURE_URL=http://127.0.0.1:<port>`. Publish the fixture port to loopback. In the API and worker use `NODE_ENV=test`, `CMS_TEST_DARAJA_CONTAINER=true`, `CMS_TEST_DARAJA_FIXTURE_URL=http://daraja-fixture:<port>`, and set `NODE_OPTIONS=--require=/fixture/daraja-browser-fixture.cjs` to match the mount path. Use synthetic values for the sandbox credentials and a synthetic `https://*.invalid/api/v1/mpesa/callback` URL. The preload redirects sandbox calls to the fixture. Keep the regular non-test `MPESA_ENVIRONMENT=disabled` during all other engineering checks.

Confirm `SELECT current_database()` on the disposable database before running the migration service. Build `api web migrate worker` with the same Compose file set, then start them with `up -d --no-build --wait migrate api worker web`. Override `APP_PUBLIC_URL` and `NEXT_PUBLIC_API_URL` to match the host web and API ports when those ports differ from defaults. For the compiled-host run, use a separately migrated database ending in `_test`, local API and Next production build processes, the separate worker entry point, and a locally bound simulator. Preload the simulator in the API and worker with the loopback fixture URL.

Set `CMS_TEST_PLAYWRIGHT_MODULE` to the installed `playwright-core` path and `CMS_TEST_CHROMIUM` if Chromium is outside `/usr/bin/chromium`. Set `CMS_TEST_WEB_URL` and `CMS_TEST_API_URL` to localhost URLs, `CMS_TEST_INBOX_URL` to the loopback Mailpit API, and `CMS_TEST_DARAJA_FIXTURE_URL` to the loopback simulator. Export the matching synthetic bootstrap credentials, `DATABASE_URL`, `CMS_TEST_DATABASE=true`, `SMTP_LOCAL_CAPTURE=true` and `CMS_BACKGROUND_JOBS=true`. Set `CMS_TEST_EMAIL_WORKER_CONTROL` to the absolute path of a test driver that accepts `pause` and `resume`. The Docker driver invokes `stop worker` and `start worker` on the isolated project. The host driver sends SIGTERM to the test worker and restarts it with the recorded configuration.

Run `node apps/api/scripts/verify-auth-browser.cjs` for the browser suite. Run `pnpm test:integration` and `pnpm test:integration:full` from the repo root with the same test safety variables, matching Mailpit SMTP settings and a separate synthetic database. Set `CMS_API_PORT` and `CMS_WEB_ORIGIN` for the running API before `pnpm verify:access`. For `node apps/api/scripts/verify-distributed-limits.cjs`, use loopback URLs for PostgreSQL and Redis, `NODE_ENV=test`, provider disabled, and an optional absolute `CMS_TEST_REDIS_CONTROL` driver that pauses and unpauses the isolated Redis service. Run that outage test independently of the browser cases.

## Executed image checks

Compose 5.8.1 built the API, web, migration and worker targets. The migration image applied all 33 migrations and exited successfully on a fresh synthetic database. API readiness passed and API, web and worker each ran as UID 1000. The queue status showed one worker, two delayed recurring schedules and completed jobs. The browser runs enabled only Mailpit and a controlled Daraja simulator and published verification ports to loopback. PostgreSQL and Redis have no host ports in the base configuration.

The worker exits on invalid configuration or PostgreSQL startup failure. The normal Compose worker has `restart: 'on-failure:3'`. After retry exhaustion, check database readiness and the sanitized worker log, correct the dependency or configuration, and start the worker again. Pending work remains in PostgreSQL and is discoverable by the restarted process.

The complete Chromium suite passed 50 milestones on normal Docker images in 6m11.026s. The compiled-host suite passed the same 50 milestones in 5m58.677s. Both used real Mailpit delivery within isolated test infrastructure and the controlled Daraja simulator. The added milestones covered invitation resend, invitation and recovery with the worker stopped, and payment settlement with the consultation tab closed. Live authorization against the Docker API passed 276 checks in 20.631 seconds, including 55 confidentiality checks.

After browser tests, a normal Redis stop and restart preserved scheduled job state. The API kept liveness and database readiness while Redis was stopped and protected password recovery with an HTTP 503. The worker rejoined, accepted a temporary interval change, exited cleanly on SIGTERM and restored the normal interval after restart. The PostgreSQL stop and restart exercised independent database readiness and liveness. [Failure and recovery results](14-failure-and-recovery-testing.md).

Scoped cleanup removed the disposable project containers, network and both test volumes. It also removed the temporary limiter and host Mailpit containers and the four project-specific image tags. Follow-up listings showed no matching test containers or volumes.
