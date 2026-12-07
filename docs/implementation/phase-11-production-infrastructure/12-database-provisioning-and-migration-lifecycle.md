# Database provisioning and migration lifecycle

Provisioning is an operator action before the first migration or when an approved credential change requires it. The database administrator starts the dedicated instance first and verifies the exact database and its ownership. Keep the four database passwords independent. Generate the three role passwords with `openssl rand -hex 32`. Put raw lowercase hexadecimal values in private operator files. Put the administrative connection credential in a mode-0600 libpq password file. Keep it outside the application secret mounts.

Use `infrastructure/postgres/provision.sh` with PostgreSQL 16 client tooling and an administrative session. It checks the exact connected database before changes, sets SCRAM password hashing, checks membership, prepares the role defaults and applies scoped ownership changes in one transaction. The role password values are passed from files to psql without putting them on the command line. Reapplying this script sets the role passwords to the supplied values. Pause affected processes and update the corresponding DSNs in their protected files during a password rotation.

For an unpublished database, attach a short-lived client to the Compose migration network. The following assumes the deployment runbook’s `compose` wrapper and `CMS_PROJECT` are configured, `CMS_PROD_DATABASE` is set in the operator shell, the operator password and role files are protected in `$operator_dir`, and the existing Compose project is verified. Its PostgreSQL image is derived from the running database container so the provisioning client matches the selected release.

```sh
db_id="$(compose ps -q db)"
db_image="$(docker inspect --format '{{.Config.Image}}' "$db_id")"
migration_net="$(docker network ls --quiet \
  --filter "label=com.docker.compose.project=$CMS_PROJECT" \
  --filter 'label=com.docker.compose.network=migrations')"
test -n "$db_id" && test -n "$migration_net"

docker run --rm --network "$migration_net" --entrypoint /bin/sh \
  --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$PWD/infrastructure/postgres,dst=/provision,readonly" \
  --mount "type=bind,src=$operator_dir,dst=/operator,readonly" \
  -e PGHOST=db -e PGUSER=cms_db_admin -e PGPASSFILE=/operator/pgpass \
  -e "CMS_EXPECTED_DATABASE=$CMS_PROD_DATABASE" \
  -e CMS_MIGRATOR_PASSWORD_FILE=/operator/migrator_password \
  -e CMS_API_PASSWORD_FILE=/operator/api_password \
  -e CMS_WORKER_PASSWORD_FILE=/operator/worker_password \
  "$db_image" /provision/provision.sh
```

Verify that the network filter identifies exactly the intended network. The psql operator connection must reach the same dedicated instance used by the release URLs. For a disposable fixture, also pass `CMS_TEST_DATABASE=true` and use a database whose name ends in `_test`. Production role provisioning requires a dedicated database and PostgreSQL cluster.

For an owner-based upgrade, quiesce the previous API and worker. Verify the exact previous object owner and pass it as `CMS_LEGACY_OWNER` to the provisioning invocation. Ownership transfer is confined to ordinary tables, sequences and enums owned by that role in the target’s public schema. Unexpected ownership aborts the transaction. Keep previous broad credentials with operators for controlled recovery and remove those credentials from running applications.

Run the one-shot release migration after provisioning or after preparing a compatible upgrade.

```sh
compose --profile maintenance run --rm migrate
```

The migration container reads the protected `DATABASE_URL_FILE` as `cms_migrator`, verifies the database, session login and effective owner, runs Prisma’s migrate-deploy command, and applies the reviewed privilege matrix. Each step is required for a successful exit. Withhold incompatible runtimes after a failure, inspect Prisma migration status under the migration identity, resolve the verified cause and rerun. The command preserves historical migrations and does not seed accounts.

Provision a named first administrator separately on an empty account table. Give only the one-shot bootstrap container the protected email and password files. The password uses the application’s existing strength policy and hashing. The serializable bootstrap rejects repeat invocations once any account exists. Existing deployments use the registered administrative recovery procedure and existing MFA controls.

```sh
compose --profile bootstrap run --rm bootstrap
```

Enroll privileged MFA on the first sign-in and retire the temporary bootstrap files under the approved credential policy. Keep the migration DSN exclusively in maintenance invocations.

Fresh role provisioning, migration and grant reapplication passed twice on `cms11_roles_test`. A fresh initial bootstrap created one privileged account and refused a repeat attempt. A separate owner-based fixture, `cms11_upgrade_test`, transferred ownership and preserved its sentinel patient and 33 applied migration entries. These are synthetic database tests.
