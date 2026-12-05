# Phase 5 baseline

Started with a clean `charles-dev-changes` tracking its remote at `48cebd73666e10804414460c689c74123f93f9fd`. The Phase 4 and 4A implementation and tests were present in `2affcd2`, `2e4f5b9` and `48cebd7`. The matching [hosted CI run](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/47491428017) succeeded.

The stack retains Node.js 24.19.0, pnpm 10.34.9, Turbo 2.11.13, Next.js 15.5.29, React 19.3.1, NestJS 11.2.10, TypeScript 5.9.3, Prisma 6.19.3 and PostgreSQL 16. The same three workspaces own web, API and shared access policy.

The previous Phase 4A evidence recorded 65 API tests, five access tests, one declarations check, 233 live authorization checks, 19 tests at each integration entry point, six browser authentication scenarios, 26 migrations, eight web lint warnings and 40 formatting exceptions. A refreshed audit returned six findings and one production-path finding. See the [measurement report](09-before-and-after-architecture.md) for the source-based baseline.
