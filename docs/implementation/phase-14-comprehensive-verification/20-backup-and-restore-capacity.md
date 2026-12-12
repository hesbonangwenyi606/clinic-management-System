# Backup and restore capacity

The checked-in `infrastructure/verification/start-recovery-fixtures.sh` completed 27 of 27 milestones, including two negative signed-prerequisite checks and the current and initial signed prerequisite successes. The local run used isolated PostgreSQL 16.16 and MinIO, matching PostgreSQL 16.16 clients, checksum-verified rclone 1.71.2, fixture-only keys, and `CMS_RECOVERY_HTTP_SMOKE=true`.

| Measurement                                                                 |             Fixture result |
| --------------------------------------------------------------------------- | -------------------------: |
| Complete rehearsal wall time                                                |                     74.3 s |
| Database backup plus compression, encryption and loopback transfer combined |                        4 s |
| Archive and migration history restoration                                   |                        1 s |
| Restore and application validation combined                                 |                       23 s |
| Rehearsal runner CPU time                                                   | 28.5 s user + 8.2 s system |

The rehearsal compared database records, relations, constraints and sequences, then checked financial totals, restored MFA and encrypted outbox keys, protected audit writes, restricted runtime and backup privileges, and live sign-in and application reads. Negative controls included the wrong database, lock contention, low-space preflight, failed connectivity, unavailable encryption, missing or corrupted artifacts, unavailable offsite target, invalid keys, incompatible migration fingerprint, populated restore target, and invalid deployment signatures. Retention tests separately passed 4 of 4.

Raw evidence is `/tmp/cms-phase14/release-backup.log`. To repeat on a local engine with `pg_dump`, `pg_restore` and `psql` 16, rclone 1.71.2, GnuPG and compiled API output, run:

```bash
CMS_RECOVERY_HTTP_SMOKE=true bash infrastructure/verification/start-recovery-fixtures.sh
PYTHONDONTWRITEBYTECODE=1 python3 infrastructure/backup/test_retention.py
```

The run used the small, fixed recovery fixture. Remaining measurements include source size, compression ratio, separate encryption and transfer timings, peak memory, temporary storage and workload impact. The runner CPU timing covers the shell subprocesses. Measure container CPU and the other missing quantities on the medium dataset against the approved storage destination before confirming a production recovery budget or the proposed one-hour RPO and four-hour RTO.

## Medium fixture follow-up

A local diagnostic extended the same rehearsal with 10,000 synthetic patients, 50,000 visits and 100,000 audit events. The source database occupied 117,373,975 bytes after performance seeding. The first encrypted backup and loopback MinIO transfer completed in 13 seconds while five read-only PostgreSQL clients queried visits and audit events. Across the 20-second load window the clients completed 89 transactions with no failures and a mean latency of 57 ms. Archive retrieval and integrity checks passed. The initial restore returned a PostgreSQL error, so this attempt supplies backup evidence and no medium restore timing.

The hosted recovery job reached the fixture launch and failed because Docker Hub denied the pinned MinIO image pull. The fixture now uses a digest-pinned Silo image on loopback with the same rclone S3 operations. [Hosted validation run](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/48941530612) · [Silo container documentation](https://silo.pgsty.com/operations/deployments/baremetal-deploy-minio-as-a-container/)

The disk-backed PostgreSQL rerun with Silo passed all 27 checks on a 117,324,823-byte source. Five read-only clients completed 96 transactions with zero failures over 20 seconds. Mean latency was 36.4 ms. The encrypted backup and transfer took 7 seconds, archive restore and history validation took 11 seconds, and restore through application validation took 52 seconds. The medium variant reused the rehearsal and adjusted the financial assertions for the additional synthetic invoices and payments. It compared the restored records against the source snapshot and validated sign-in and application reads. Production storage, sustained mixed writes, and witnessed recovery remain open.
