# Server sizing and resource recommendations

A minimum production configuration was not verified. For a restricted sizing trial, use 4 vCPU and 8 GiB as the starting comparison point and 8 vCPU and 16 GiB as a headroom comparison if the full stack and concurrent backup exceed the smaller envelope. Treat 2 vCPU and 4 GiB as a constrained comparison to test separately. The medium database was about 112 MiB, but that measures synthetic storage only. Concurrent builds and unrelated host activity affected local results.

Derive disk allocation from measured database and indexes, WAL, retained logs, verified release images, rollback images, encrypted backup temporary files and filesystem headroom. Size offsite storage separately against measured compressed encrypted bytes and the approved retention policy. Production pulls immutable images. Local image builds can consume much more storage than runtime pulls.

Scale or revise the workload when sustained CPU/memory pressure, elevated pool waits, increasing job age, backup overruns or operation-specific latency misses repeat under approved traffic. Benchmark with monitoring and backup active before converting these trial configurations into a production recommendation.

One idle fixture snapshot after monitoring sidecars stopped showed API 78.8 MiB, worker 59.45 MiB, PostgreSQL 27.47 MiB and Redis 5.47 MiB. These values omit the web, ingress, monitoring, backups and operating system and cannot establish a host minimum.
