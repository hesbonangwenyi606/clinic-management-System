# Redis production security and persistence

Redis 8.4.4 Alpine uses the existing digest pin and one dedicated instance per deployment. Its private data network carries the API and worker client traffic. The Redis process reads an ACL file as its image user. Disable the default user and enable the named `cms` identity with the SHA-256 digest of an independently generated password. Redis receives the ACL and a protected password file for the health probe. API and worker receive their Redis connection URL in a separate file.

Use this ACL shape with the digest generated from the exact password bytes, excluding the trailing newline.

```text
user default off
user cms on #<sha256-password-digest> ~* &* +@all
```

The credential is shared by the API and BullMQ worker because their ioredis commands, blocking operations and Lua scripts use the same dedicated Redis instance. The namespace partitions application keys. The ACL currently permits all commands and limits access by identity, network and deployment custody. Review narrower command grants with the actual queue version before imposing them.

The defaults are 128 MiB Redis maxmemory, 384 MiB container memory, 128 clients, noeviction, append-only persistence and one-second fsync. Allow room for the allocator, process RSS, AOF rewrite and filesystem overhead. The project-specific `redis_data` volume persists AOF state under `/data`. When maxmemory rejects writes, abuse-sensitive HTTP operations retain their bounded failure policy and PostgreSQL retains the authoritative work.
