# Developer migration and rollback

Keep the current environment file and local database volume. Save or set aside any local edits before switching checkouts. A fresh checkout or separate directory is the simplest way to avoid reusing the npm dependency layout. Existing developers who reuse their checkout should close dev servers and move the old root and per-workspace `node_modules` directories outside the checkout before installing. Keep the original npm lockfile available through Git history for rollback.

## Linux

Use your Node version manager to select the version in `.node-version` with `nvm use "$(cat .node-version)"` and use Corepack or the official pnpm installer to make the root packageManager version (pnpm 11.23.0) available. Check both pins before installing.

```bash
node --version
corepack enable
pnpm --version
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:validate
pnpm check
```

## Windows PowerShell

Select the Node.js version in `.node-version` with your Windows version manager. Enable Corepack or install the pinned pnpm version using the official installer. If PowerShell blocks the shim, invoke `pnpm.cmd`.

```powershell
node --version
corepack enable
pnpm.cmd --version
pnpm.cmd install --frozen-lockfile
pnpm.cmd db:generate
pnpm.cmd db:validate
pnpm.cmd check
```

## Local development

1. Use `.env.example` to create a root `.env` when you do not yet have one. Review the database target, JWT signing secret, allowed web origin and optional bootstrap identity. Leave SMTP and M-Pesa credentials unset for synthetic verification.
2. With the existing Compose configuration, provide a local URL-safe database password and start PostgreSQL using `docker compose up -d db`. Keep the existing volume. The default host port is 5432 on loopback and can be changed using `POSTGRES_PORT`.
3. Run `pnpm db:deploy` and `pnpm db:seed` only for an approved target. Run `pnpm dev` for both apps, or filter to `@cms/web` or `@cms/api`. The web reads optional `NEXT_PUBLIC_API_URL` from its shell or `apps/web/.env.local`, while the backend retains its root `.env` semantics.
4. To run the whole local topology in containers, configure the root environment and use `docker compose up --build -d`. The initializer applies migrations and then seeds. Use `docker compose ps` and `docker compose logs migrate api web` for startup diagnostics.
5. For integration, point `DATABASE_URL` to an explicitly approved disposable database ending in `_test`, set `CMS_TEST_DATABASE=true`, deploy migrations and run `pnpm test:integration:full`. Keep mail and payments disabled.

Use `pnpm exec turbo run build --filter=@cms/api` for a filtered API build with Prisma generation ordered by Turbo. To run the underlying Nest command through pnpm directly, run `pnpm db:generate` before `pnpm --filter @cms/api build`. For stale build artifacts, test with `pnpm exec turbo run build --force`. If the lockfile is rejected, verify the exact tool versions and keep the committed lockfile as the install authority.

## Rollback

Keep the Phase 1 working directory and review evidence intact. Open the known previous commit or release in a separate checkout, verify its own runtime requirements, and install with that release's npm lockfile. Point it at an approved synthetic environment or reuse a verified compatible local database configuration. Rebuild and smoke-test the previous app images before switching local processes. Keep the database and backups outside either checkout.

Phase 1 changes neither schema nor historical migrations, so a database schema rollback is unnecessary. If another phase has already applied migrations, independently verify backward compatibility before starting older application binaries. Rebuild the web when its public API URL changes. A rollback restores the previous package manager layout and tooling, including its documented debt and advisories.
