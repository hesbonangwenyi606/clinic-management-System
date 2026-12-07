# Resource sizing and storage

The reference plans below are candidates for a single clinic. Phase 10 sampled short report-service workloads on synthetic data, with six PostgreSQL connections observed at five concurrent callers including the sampler. The source evidence supports retaining bounded pools. Sustained workload, concurrent large reports and clinic-specific capacity remain to be measured. [Phase 10 benchmarks](../phase-10-performance-and-background-jobs/03-baseline-benchmarks.md)

| Planning profile          |    CPU |   RAM |    SSD | Intended evaluation                                                     |
| ------------------------- | -----: | ----: | -----: | ----------------------------------------------------------------------- |
| Small synthetic staging   | 2 vCPU |  4 GB |  80 GB | Evaluate deployment and low-concurrency synthetic smoke workflows       |
| Initial clinic candidate  | 4 vCPU |  8 GB | 160 GB | Apply the initial service limits and keep host and maintenance headroom |
| Higher-capacity candidate | 8 vCPU | 16 GB | 320 GB | Evaluate with workload measurements before increasing replicas or pools |

## Initial container ceilings

| Service                         | Memory ceiling | CPU ceiling |
| ------------------------------- | -------------: | ----------: |
| Nginx                           |        128 MiB |        0.50 |
| Web                             |        512 MiB |        0.75 |
| API                             |        768 MiB |        1.00 |
| Worker                          |        512 MiB |        0.75 |
| PostgreSQL                      |      1,024 MiB |        1.50 |
| Redis                           |        384 MiB |        0.50 |
| One-shot migration or bootstrap |        768 MiB |        1.00 |

The steady-service memory ceilings total 3,328 MiB. The per-service CPU ceilings allow bursts and share physical cores. They are not reservations. Either one-shot job adds up to 768 MiB, so a 4 GB host needs a quiesced maintenance configuration and measured headroom for the OS and Docker Engine. PostgreSQL starts at 100 connections and 256 MiB shared buffers. Redis starts at 128 MiB configured maxmemory inside its container ceiling. The difference accommodates Redis process, client and persistence overhead and remains subject to testing under real write and queue pressure. The Compose limits and these profiles are planning settings.

## Database connections

API replicas allow eight Prisma connections and worker replicas allow four by default. Checkout timeout is five seconds. Provisioning and migration are run in a maintenance window. The planning reserve covers a migration procedure, admin diagnostics, and future backup/recovery connections before routine scaling. Follow the [PostgreSQL production configuration](13-postgresql-production-configuration.md) when changing limits.

| API replicas | Worker replicas | Runtime maximum | Migration reserve | Administration reserve | Backup/recovery reserve | Planned subtotal |
| -----------: | --------------: | --------------: | ----------------: | ---------------------: | ----------------------: | ---------------: |
|            1 |               1 |              12 |                 4 |                      4 |                       4 |               24 |
|            2 |               1 |              20 |                 4 |                      4 |                       4 |               32 |
|            2 |               2 |              24 |                 4 |                      4 |                       4 |               36 |

## Persistent and writable paths

- PostgreSQL data lives in the named database volume at `/var/lib/postgresql/data`. Preserve its configured owner and permissions. Continue to size the volume for indexes, WAL, concurrent report activity and planned maintenance.
- Redis persists queue state in its named `/data` volume. Budget disk for AOF growth, rewrite overlap and headroom under the configured memory ceiling.
- TLS certificate and key material lives in protected host storage and is mounted read-only into the edge. Keep the certificate lineage through reloads and upgrades.
- Keep per-deployment secret/configuration files in restricted host storage. Node framework temporary and cache paths belong on the explicit writable mounts in the [Compose report](04-production-docker-compose.md).
- Budget the root filesystem separately for installed images, bounded container logs, OS updates and incident artifacts. Reserve space for future backup staging, with access and expiry policies independent of application data volumes.

From the production project context, inspect named volume mountpoints with `docker volume inspect <exact-volume-name>`. Compare `df -h`, `df -ih`, `docker system df` and `docker stats --no-stream` before a release. Use `docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}' <container-id>` during incident triage. A named volume preserves data during container replacement. Backup acceptance requires a separately managed copy and restore procedure.

## Disposable HTTPS sample

After the synthetic browser workload, approximate cgroup memory usage was 3.1 MiB for Nginx, 58.6 MiB for web, 79.8 MiB for API, 48.8 MiB for worker, 35 MiB for PostgreSQL and 7.3 MiB for Redis. These are idle snapshots under the configured ceilings. They do not size peak clinical traffic, concurrent large exports or migration peaks.

Redis reported 3,771,176 bytes of used memory, 11,296,768 bytes of RSS, 233 keys and a 48,892,601-byte AOF. The AOF includes historical synthetic churn. Compare its current and base sizes across a representative workload and reserve disk for the old and rewritten files during rewrite. Rate-limit keys expire with their windows and BullMQ retention bounds completed and failed records. At the memory ceiling Redis rejects writes under `noeviction`. Recheck worker progress, durable PostgreSQL work and memory pressure before raising limits.
