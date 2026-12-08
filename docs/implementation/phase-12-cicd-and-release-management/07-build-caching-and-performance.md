# Build caching and performance

Node setup caches pnpm's content-addressed store using the root lockfile and runner OS; the Node version is set from `.node-version`. Installation remains frozen and Prisma generation always runs. Turbo remote caching remains disabled. Container builds use BuildKit's native cache mounts for pnpm store; release builds are tag-only, so untrusted PRs cannot write release cache state. Browser binaries use the runner system package; no test database, Redis state, secret, env file or patient fixture is cached.

Cold/warm timing was not measured locally. Hosted runs are unavailable. The repeatable `pnpm check` aggregate is the canonical engineering gate; it avoids running each build/test step twice.
