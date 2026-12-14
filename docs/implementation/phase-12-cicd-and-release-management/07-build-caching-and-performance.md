# Build caching and performance

Node setup caches pnpm's content-addressed store using the runner OS, root lockfile, root manifest and workspace configuration. The pinned pnpm setup action reads pnpm 11.23.0 from `packageManager`, separating the v11 store from previous caches through the changed manifest hash. In each job, the Node version is set from `.node-version`. Installation remains frozen and Prisma generation always runs. Turbo remote caching remains disabled. Container builds use a locked BuildKit cache mount for the pnpm store. Release builds are tag-only, so untrusted PRs cannot write release cache state. Browser binaries use the runner system package; no test database, Redis state, secret, env file or patient fixture is cached.

Cold/warm timing was not measured locally. Hosted cache performance for pnpm 11 remains unverified. The repeatable `pnpm check` aggregate is the canonical engineering gate; it avoids running each build/test step twice.
