# Deployment and backup integration

Deployment and rollback enter one release script that acquires the common lock before checking recorded state. The backup prerequisite is the repository's `infrastructure/backup/check-deployment-prerequisite.cjs`. It validates an appropriately recent verified backup for the database and environment, ciphertext checksum, current migration and recovery-key identity, and signed, recently witnessed recovery evidence. Compatibility for the proposed release is checked separately by the existing deployment and rollback checkers.

Deployment, smoke checks and startup take the database name, secret directory, domain and origin from the protected deployment file. They clear inherited values for these settings before calling Compose so the reviewed backup and smoke evidence apply to the configured target.

Rollback requires a previously verified compatible release and keeps the database schema in place. The rollback path skips migrations. Failed deployment leaves recorded failure state, which blocks automatic startup until an operator resolves it. No deployment failure automatically initiates restoration.

Use the same `CMS_DEPLOY_LOCK_FILE` for deployment, rollback, host startup, backup and recovery of the environment. Put it in a root-controlled directory and precreate it with group read access for the backup identity. Place the release state in a root-owned setgid directory with the backup service group and no group write access. Deploy writes the state atomically with mode 0640 so the backup identity can read the recorded revision and migration fingerprint. Enable overlays consistently for deployment and boot, and retain monitoring containers during application replacements. Run the storage preflight before pulling or switching images. Consent and evidence for restoring production remain separate operational decisions.

Set these values in the protected deployment environment file. Use absolute paths and restrict modifications to the release operator and recovery custodian as applicable.

| Setting                                                                                         | Expected value                                                                                                          |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `CMS_BACKUP_DIRECTORY`, `CMS_BACKUP_LATEST_MANIFEST`                                            | Verified local backup directory and its `latest.manifest.json` pointer.                                                 |
| `CMS_BACKUP_ENVIRONMENT`, `CMS_PROD_DATABASE`                                                   | Exact source environment and database identifiers.                                                                      |
| `CMS_BACKUP_MAX_AGE_SECONDS`                                                                    | Approved maximum age for the selected backup.                                                                           |
| `CMS_BACKUP_RECOVERY_KEY_FINGERPRINT`                                                           | Full fingerprint of the approved OpenPGP key used by backup.                                                            |
| `CMS_BACKUP_VERIFICATION_RECEIPT`, `CMS_BACKUP_RECEIPT_SIGNATURE`, `CMS_BACKUP_RECEIPT_KEYRING` | Witnessed restore receipt, detached signature and a dedicated keyring containing only approved verification identities. |
| `CMS_BACKUP_VERIFICATION_MAX_AGE_SECONDS`                                                       | Approved window for evidence from a witnessed recovery run.                                                             |
| `CMS_BACKUP_BASELINE_MIGRATION_FINGERPRINT`                                                     | Reviewed baseline fingerprint for initial release when an active release state is unavailable.                          |

Record a receipt only after an isolated compatible restore and integrity review. The JSON requires `schemaVersion` 1, `result` equal to `restore_verified`, `testedBackupId`, `testedCiphertextSha256`, `sourceEnvironment`, `database`, `migrationFingerprint`, `gpgRecipientFingerprint`, `recoveryKeyFingerprint`, `verifiedAt` and `validUntil`. Sign the exact file under the independent receipt signing identity with `gpg --detach-sign`. Verify before the maintenance window with the same entry point used by deployment.

```bash
node infrastructure/backup/check-deployment-prerequisite.cjs "$CMS_DEPLOY_ENV_FILE" "$CMS_DEPLOY_STATE_FILE"
```

The newest encrypted backup and the independently tested restore may be different artifacts from the same compatible source, key and migration history. A matching receipt alone cannot substitute for current ciphertext and offsite evidence. Record the tested artifact ID and digest, validation results and approval in the recovery evidence register.

## Phase 13A runtime rehearsal

`deploy.sh` calls the shared runtime function only after all existing preflight and authenticated artifact checks pass. The disposable rehearsal uses the same function with the isolated Compose wrapper and fixture state evidence. It leaves the real attestation and backup checks in the production entry point. See the [Phase 13A closeout](24-final-closeout-report.md) for the tested path and remaining release gates.
