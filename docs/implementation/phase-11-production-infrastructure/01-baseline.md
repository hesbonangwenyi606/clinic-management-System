# Starting state and inherited evidence

At the start of this handoff review, `charles-dev-changes` already contained an uncommitted Phase 11 implementation and draft reports. The closeout preserves those changes and lists all paths relative to the committed Phase 10 baseline. HEAD and `origin/charles-dev-changes` were both `47af2b0973d55169435e8717568b80897e663a73`. This commit records the Phase 10 closeout and follows `4291388` (API), `6994481` (web), `9a81519` (verification), and `46bdeca` (Docker). The repository contains all 33 historical migration directories. The earlier Phase 10 report records Validate CMS run `47649608176` as successful on this exact SHA, with a duration of 2m05s. During this handoff, both `gh run list` and the direct run page were inaccessible, so the hosted result is recorded historical evidence and remains independently unverified here. [Recorded Phase 10 hosted run](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/47649608176)

## Versions

| Component                  | Starting evidence                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------- |
| Node, pnpm, Turbo          | 24.19.0, 10.34.9 and 2.11.13 in `.node-version`, the root manifest and lockfile       |
| Next, React                | 15.5.29 and 19.3.1 in the lockfile                                                    |
| Nest, TypeScript, Prisma   | 11.2.10, 5.9.3 and 6.19.3 in the lockfile                                             |
| PostgreSQL, Redis          | Development Compose uses PostgreSQL 16 and digest-pinned Redis 8.4.4 Alpine           |
| BullMQ, ioredis            | 6.7.12 and 6.1.1 fixed in `apps/api/package.json`                                     |
| Browser libraries          | Tailwind 4.1.18, shadcn/ui source components, TanStack Query 5.90.12 and Table 8.21.3 |
| Development infrastructure | Docker Compose with optional host access and Mailpit overlays                         |
| Workspace membership       | `apps/web`, `apps/api`, and `packages/access`                                         |

## Regression baseline

Phase 10 recorded 69 API unit tests, five shared access tests, one declaration check, seven web tests, 29 tests per integration command, 276 live HTTP authorization checks including 55 confidentiality checks, and 50 Chromium milestones per compiled-host and normal Docker environment. It recorded 89 API route registrations, 33 migrations, zero API and web lint warnings, 24 grandfathered format exceptions and six dependency advisories including one high-severity production path. These are inherited results. Phase 11 executions belong in the [production-like verification report](21-production-like-verification-report.md). [Phase 10 verification](../phase-10-performance-and-background-jobs/17-verification-report.md)

The preceding phases establish the workspace and deployment artifacts, role projections, PostgreSQL constraints, account lifecycle and MFA, API boundaries, browser session isolation, chart and ledger integrity, confidential-access auditing, and background processing. Production packaging and role grants must preserve those contracts. The Phase 4A and Phase 9 closeouts establish the reference evidence for authentication and audit, and Phase 10 adds the worker's independent PostgreSQL pool and Redis outage behavior.
