# Phase 1 completion report

Phase 1 migrates the existing single-clinic application in place. The npm workspaces and sequential npm build scripts were replaced with pnpm's workspace links and a Turbo task graph. The application architecture remains a Next.js client and a NestJS modular monolith backed by PostgreSQL. The migration preserves clinical and financial rules, backend authorization, the Prisma schema and historical migrations. Production release blockers remain in the [active roadmap](../IMPLEMENTATION_ROADMAP.md).

## Architecture and versions

| Technology               | Version              |
| ------------------------ | -------------------- |
| Node.js                  | 24.19.0              |
| pnpm                     | 10.34.9              |
| Turborepo                | 2.11.13              |
| Next.js                  | 15.5.29              |
| React and React DOM      | 19.3.1               |
| NestJS core              | 11.2.10              |
| TypeScript               | 5.9.3                |
| Prisma and Prisma Client | 6.19.3               |
| PostgreSQL               | 16 in Compose and CI |
| ESLint                   | 9.39.4               |
| Prettier                 | 3.8.3                |

```text
.
├── apps/
│   ├── api/        # Nest source, Prisma schema/migrations/seeds, offline config, scripts and tests
│   └── web/        # Next App Router source, components, public assets and public env example
├── packages/
│   └── access/     # CommonJS policy, generated declarations and parity checks
├── scripts/        # Format gate, database verification and backup tools
├── docs/
│   ├── production-readiness/
│   └── implementation/
│       ├── IMPLEMENTATION_ROADMAP.md
│       └── phase-01-monorepo/
├── .github/workflows/ci.yml
├── .dockerignore, .editorconfig, .env.example, .gitattributes, .gitignore
├── .node-version, .prettierrc, .prettierignore, .prettier-baseline.json
├── AGENTS.md, README.md, Dockerfile, compose.yaml
├── package.json, pnpm-workspace.yaml, pnpm-lock.yaml, turbo.json
└── index.html, styles.css, clinic-website-test-guide.pdf
```

Both applications consume the existing `@cms/access` policy. The browser uses the Nest HTTP API for clinic data. Nest is the authoritative enforcement boundary and the only application with Prisma and database access. UI stays in the web app. Future Redis, queues and worker entry points stay within `apps/api`. The original inventory of three workspaces is complete.

Turbo schedules development in persistent uncached processes, builds the apps independently, and propagates the access source hash via transit tasks. API generation runs uncached before consuming tasks, including when Turbo restores a build. Build artifacts are Nest `dist` and Next `.next` excluding build and development caches. The web task hashes its build-time public API URL and production dotenv files. Cache is local. Integration, migrations, seeds and database operations run outside build caching.

## Review and commits

Suggested review order, with no automatic staging or commits.

1. `build: migrate the workspace to pinned pnpm and Turbo` — root manifest, replacement lockfile, workspace and Turbo configs, runtime pin, and app package script and dependency changes. Include offline Prisma config here to keep generation usable.
2. `refactor(access): derive declarations and verify policy parity` — `packages/access` runtime annotations, declarations, compiler and tests. The package manifest's compiler dependency belongs with the lockfile update.
3. `chore: add lint and formatting checks` — application ESLint configs, unused web binding fixes, editor/formatter files, controlled baseline and format script. Keep future formatting-only cleanup separate.
4. `build: migrate Docker, CI, and database utilities` — Dockerfile, Compose, ignores, workflow, environment examples, initializer and database/access scripts.
5. `docs: document the workspace migration and release gates` — README, AGENTS, active roadmap and Phase 1 reports. The pre-existing audit and IDE files are outside these groups.

See the [verification report](04-verification-report.md) for the acceptance checklist, baseline comparison and remaining verification.

## Acceptance and Phase 2

The npm service baseline and the migrated service suite both ran 60 passing tests. The new access package adds four policy and export checks plus a declaration drift check. Both integration scenarios pass on disposable PostgreSQL. The quality gate, cold and restored builds, Prisma ordering, parallel development and all three Docker image targets passed.

Phase 1B resolved the verifier mismatch using the owner-approved department rules. The live verifier passed 180 HTTP checks on isolated PostgreSQL, including 27 for each clinician role. In each role case, the API returned the approved care records, denied CATERING and restricted writes, and left denied-mutation snapshots unchanged. The separate PostgreSQL integration suite passed both existing scenarios. The GitHub Actions access job was exercised locally, with hosted execution and native Windows still outstanding. See the [final remediation report](07-final-remediation-report.md).

Phase 1C completed the rebase onto `d909a8f` and verified Node.js 24.19.0 on Linux. The root engine accepts `>=24.19.0 <25`. See the [runtime and Git closeout](08-runtime-compatibility-and-git-closeout.md) for current measurements and hosted CI status.

SEC-01, DEP-01 and all other outstanding production findings remain open. The owner-approved department matrix leaves patient-level scope and field-level projections for Phase 2. Local evidence supports review of the runtime change. Integrated Phase 1 acceptance requires a passing hosted CI run on the reviewed commit. Phase 2 requires separate approval.

**PHASE_01_COMPLETE**
