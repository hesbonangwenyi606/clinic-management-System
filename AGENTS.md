# Clinic Management System

Use the pinned Node version in `.node-version` and the exact pnpm version in the root manifest. Use `pnpm install --frozen-lockfile`, `pnpm check` and `git diff --check`. Run focused filtered commands during development. For a filtered Turbo build use `pnpm exec turbo run build --filter=@cms/web` or `--filter=@cms/api`.

- `apps/web` owns Next.js, UI, browser state, frontend validation and the API client.
- `apps/api` owns NestJS, authentication, authorization enforcement, clinical and financial rules, Prisma, migrations, seeds and all database access. Future Redis, BullMQ and worker entry points belong here.
- `packages/access` owns shared permission and visit policy definitions. Treat changes as security-sensitive. Review backend enforcement and exercise parity and declarations. The web's policy checks serve UI and navigation.
- App dependencies point to `@cms/access`. Each app communicates across the API boundary. Avoid app-to-app source imports. Justify any new shared package with consumers, ownership and benefit, and get approval first.

Use disposable synthetic PostgreSQL for integration checks. Verify the connection target before migration or seeding, require a database name ending in `_test` and set `CMS_TEST_DATABASE=true` for integration tests. Preserve existing application guards and historical migrations. Keep provider calls disabled for engineering checks. Keep secrets and patient data out of builds, logs and caches. Preserve developer work and keep historical audit documents intact.

The [active roadmap](docs/implementation/IMPLEMENTATION_ROADMAP.md) tracks release blockers. Review evidence before changing a finding's status. Use scoped changes, report executed and skipped checks distinctly, and seek explicit authorization for deployments, commits and pushes.
