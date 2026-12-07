# Deployment and rollback runbook

Use the standalone `compose.prod.yaml` from the intended release. Select one persistent unique Compose project name per clinic and record the exact release revision plus image tags and digests. Each clinic requires a dedicated PostgreSQL cluster for the fixed role names. Keep the project name, data volumes and certificate lineage across compatible application updates.

```sh
compose() {
  docker compose -p "${CMS_PROJECT:?set the approved project}" \
    --env-file "${CMS_CONFIG:?set the protected production environment file}" \
    -f compose.prod.yaml "$@"
}
compose config --quiet
```

## First installation

1. Confirm host access, firewall rules, clock, disk and backup prerequisites. Begin with `.env.production.example` and store the real environment file outside the source tree. Set `CMS_PROD_DOMAIN` and `CMS_PROD_ORIGIN` to the approved matching hostname and HTTPS origin. Configure `CMS_SECRET_DIR`, `CMS_TLS_DIR` and `CMS_ACME_DIR`. Assign an unused RFC 1918 edge range in `CMS_EDGE_SUBNET` and reserve its Nginx address in `CMS_NGINX_EDGE_IP`. Check the range against host routes and existing Docker networks. Use the certificate issuer and challenge flow in the [TLS procedures](07-tls-and-certificate-management.md).
2. Import the reviewed images under explicit release tags. Set `CMS_API_IMAGE`, `CMS_WEB_IMAGE` and `CMS_MIGRATE_IMAGE` to the recorded release references. Confirm that the web artifact targets same-origin API routing. Record digests for PostgreSQL, Redis, edge and application artifacts.
3. Start only PostgreSQL and Redis using the production definition. Record the backing volume identities and verified PostgreSQL database name. Provision roles using the controlled administrator procedure in the [database lifecycle](12-database-provisioning-and-migration-lifecycle.md).

   ```sh
   compose up -d --no-build --wait db redis
   ```

4. Run the one-shot migration profile with its own database URL. Verify its successful exit and grants before starting runtime services.

   ```sh
   compose --profile maintenance run --rm migrate
   ```

5. If this is an empty installation that needs its first named administrator, run the separate authorized bootstrap in the [database lifecycle](12-database-provisioning-and-migration-lifecycle.md), supplying the temporary administrator files only to the short-lived invocation. Enroll privileged MFA and verify the authorized administrator can sign in before retiring those bootstrap files.

   ```sh
   compose --profile bootstrap run --rm bootstrap
   ```

6. Start API, worker, web and Nginx after migration and certificate success. Export the approved `CMS_PROD_ORIGIN` in the operator shell for the probes below. Confirm edge HTTPS routing and redirect, application and PostgreSQL readiness, authenticated HTTPS behavior and worker progress. Use the [production-like verification report](21-production-like-verification-report.md) to select synthetic smoke checks and expected results.

   ```sh
   compose up -d --no-build --wait api worker web nginx
   compose ps
   curl --fail --silent --show-error "$CMS_PROD_ORIGIN/api/v1/health/live"
   curl --fail --silent --show-error "$CMS_PROD_ORIGIN/api/v1/health/ready"
   compose exec -T worker node dist/jobs/status.js
   ```

7. Record the deployed release and verification outcome. Route unfinished infrastructure, workflow or ownership checks to the designated owner before enabling patient data.

## Subsequent release

Confirm the exact revision and compatibility with the current schema and pending background records. Verify available space and the approved pre-change backup identifier. Stage validated configuration and immutable image references. During an approved maintenance window, close public writes and quiesce the API and affected workers. Run the one-shot migration command and check its exit status. Apply and test runtime privileges before resuming compatible services. Verify readiness, proxy, access controls, audit insertion and the relevant background work. Reopen service and record the release.

## Rollback

| Failure area                     | Controlled response                                                                                                                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nginx or configuration           | Restore the approved prior configuration. Validate syntax and TLS before reload. Keep the same protected certificate lineage, network bindings and volume mappings.                                                                     |
| API or web release               | Check compatibility of the previous artifacts with the current data schema and runtime grants. Recreate services from the recorded immutable references and repeat readiness and authorization smoke tests.                             |
| Worker release                   | Stop incompatible processors before replacing application services. Confirm compatibility with encrypted outbox payloads, outbox key, payment reconciliation state, queue namespace and scheduled job definitions before resuming work. |
| Redis configuration              | Restore the approved Redis configuration or client credential set while preserving the AOF volume and namespace. Check worker progress and distributed rate limits after restart.                                                       |
| Runtime grants                   | Reapply the prior approved explicit matrix only if it matches current schema and binary requirements. Keep restricted runtime roles and audit write protections.                                                                        |
| Failed migration                 | Halt application promotion, preserve migration history and capture the failed migration identifier and database state. Use a reviewed forward fix or the database lifecycle recovery procedure.                                         |
| Unrecoverable schema/data change | Use a DBA-approved restore with the independently verified backup and matching encryption keys. Account for lost writes, reconciliation and audit evidence before restoring service.                                                    |

An application rollback leaves applied migrations in history. Keep PostgreSQL and Redis volumes, and their identities and credentials, through application recreation. Resolve schema, worker or key incompatibility with a forward fix or a coordinated recovery decision.
