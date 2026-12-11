# Database restore and disaster recovery

Reserve an isolated, empty PostgreSQL 16 target and select the release checkout matching the backup migration fingerprint. Recover the manifest through the trusted storage or custody channel, confirm the SHA-256 independently, and obtain the matching OpenPGP private key through the approved procedure. Check the actual data mount, inodes, disk, temporary scratch capacity and PostgreSQL major before starting. Keep the old environment and its evidence intact.

For synthetic rehearsals set `CMS_TEST_DATABASE=true`, `CMS_RESTORE_CONFIRM_DATABASE` to the exact new `_test` name, `CMS_RESTORE_TEST_DATABASE_URL_FILE` to a protected loopback connection string, `CMS_RESTORE_DATA_MOUNT` to the verified target filesystem, and `CMS_DEPLOY_LOCK_FILE` to the shared operations lock. Run:

```bash
infrastructure/backup/verify-backup.sh "$ARTIFACT" "$TRUSTED_MANIFEST_SHA256"
infrastructure/recovery/restore-test.sh "$ARTIFACT" "$TRUSTED_MANIFEST_SHA256"
```

The restore helper acquires the exclusive operations lock, verifies server and destination, refuses populated databases or other connected clients, decrypts into private tmpfs and restores in one transaction without cleanup flags. It checks migration history before and after restoration. Run the helper against a dedicated isolated server with access limited to recovery operators throughout the restore. It neither provisions database roles nor starts the application automatically.

To restore runtime privileges, run `infrastructure/postgres/provision.sh` with the exact restored database and legacy restore owner while connected as an authorized administrator. Then apply `apps/api/prisma/production-grants.sql` as `cms_migrator` in the configured schema owner role. Verify ownership, migration history, role denial tests, contents, financial reconciliation and relevant application compatibility. The synthetic harness performs these steps without running schema migrations on the target. Reprovision the monitoring database schema separately after restoring; its aggregate function does not belong to the authoritative backup. Never start the worker or reconnect live providers until the financial and email reconciliation steps are signed off.

For an actual disaster, scope an authorized work order to a new provisioned production database on an isolated server and follow the same sequence with verified credentials and target discovery. Only the synthetic guardrail path is automated here. Keep the production restoration isolated until clinical and financial owners approve the recovered state and external reconciliation. An application rollback does not trigger data restoration.

Run `infrastructure/backup/rehearse.sh` against fresh PostgreSQL 16 and MinIO loopback fixtures for deterministic row-by-row checks, financial totals and links, migration metadata, constraints, sequence state, runtime grants and application MFA and outbox key compatibility. The source is `cms13_recovery_source_test` and the harness creates `cms13_recovery_target_test`. It also injects isolated backup and recovery failures and verifies the signed deployment prerequisite.

With the API built, set `CMS_RECOVERY_HTTP_SMOKE=true` to start the compiled application only on a dynamic loopback port. It uses the restored `cms_api` identity, SMTP settings absent, M-Pesa disabled and background processing disabled. It checks password sign-in, original MFA enrollment and synthetic data through clinical, financial, audit, privacy and reconciliation endpoints.
