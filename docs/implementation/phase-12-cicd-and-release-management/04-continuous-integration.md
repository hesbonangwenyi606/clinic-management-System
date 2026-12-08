# Continuous integration

The `Validate CMS` workflow installs with the frozen lockfile, generates Prisma, validates schema, runs the aggregate `pnpm check` and `git diff --check`, and separately runs both integration commands against a disposable uniquely named `_test` PostgreSQL database with `CMS_TEST_DATABASE=true`. `pnpm check` already covers format, lint, typecheck, build and compiled/access/web tests; repeating its constituent commands in one job was removed to avoid duplicate cost. Access verification starts the compiled API and calls `pnpm verify:access`. Distributed rate-limit verification gets an isolated PostgreSQL and Redis service and executes `verify-distributed-limits.cjs`.

The Compose resolution job uses clearly invalid sample hosts and immutable digest-shaped image placeholders. No production credentials or real data are present. PostgreSQL service lifecycle is runner-scoped and destroyed with the job. Integration tests use SMTP/provider-off settings.

Release-tag verification repeats core engineering and integration checks before the publication job. `pnpm` restore cache comes from setup-node keyed by lockfile and runner/runtime. No Turbo remote cache is used. CI workflow itself has not run on GitHub in this session.
