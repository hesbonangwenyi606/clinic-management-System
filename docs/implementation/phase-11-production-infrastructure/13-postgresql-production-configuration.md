# PostgreSQL production configuration

The production definition pins PostgreSQL 16.16 Bookworm by digest. The `postgres_data` volume is mounted at `/var/lib/postgresql/data`. The instance joins the private data and migrations networks. The initial administrator password is read from the protected `postgres_password` file. A fresh volume initializes UTF-8 and SCRAM authentication on local and host connections. Existing volumes retain their established authentication configuration. Verify `pg_hba.conf` and approved administrative access before an authorized upgrade from an earlier authentication policy.

Server defaults in Compose include UTC, 100 connections, 256 MiB shared buffers and a 60-second idle transaction timeout. Production runtime identities have a 30-second statement and idle-transaction timeout per database. Primary maintenance operations retain reviewable migration lock settings. PostgreSQL fsync, full-page writes, WAL, checkpointing and autovacuum retain standard behavior. The application still calculates financial date ranges using Nairobi rules.

Statement logging is off. PostgreSQL retains terse error logging while suppressing statement text and error parameter dumps. Availability checks and migration output provide operational context without printing credentials.

## Connection budgets

| API replicas | Worker replicas | Runtime pool ceiling |
| -----------: | --------------: | -------------------: |
|            1 |               1 |                   12 |
|            2 |               1 |                   20 |
|            2 |               2 |                   24 |

The API defaults to eight connections, the worker to four, and pool checkout to five seconds. Budget a separate maintenance window for migration and bootstrap. As a planning allowance, reserve five connections for migration or privilege checks, three for administration, and five for later backup and recovery activities. At two API and two worker replicas, that leaves 63 of the initial 100 connections outside the listed commitments, including PostgreSQL’s reserved connections and health probes. These allowances are planning headroom. Validate representative load and host memory before raising database or process limits.

Check `current_database()`, `pg_stat_activity`, `SHOW max_connections`, `SHOW shared_buffers` and PostgreSQL readiness inside the isolated environment. Inspect PostgreSQL data volume usage explicitly as part of storage reviews. The disposable tests cover fresh and upgraded privilege configuration and direct runtime role checks. Sustained queue and report load against production sizing remains a separate acceptance exercise.
