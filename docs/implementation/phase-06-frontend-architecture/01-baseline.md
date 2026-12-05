# Phase 6 baseline

Started on `charles-dev-changes` at `35cb7df16d38ea5bcaa8da5bba060b88112d1666` with a clean working tree. Phase 5's hosted run passed. [GitHub Actions](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/47496330911)

Pinned Node 24.19.0 and pnpm 10.34.9. The existing stack is Turbo 2.11.13, Next.js 15.5.29, React 19.3.1, TypeScript 5.9.3, NestJS 11.2.10 and Prisma 6.19.3. PostgreSQL 16 and pinned Mailpit are used for isolated verification. The root project coordinates three workspaces.

There were 27 files under `apps/web/src`, including 16 explicit client modules. The single root screen was 2,277 lines. The global stylesheet was 1,408 lines of partly compact CSS. Phase 5 reported 67 API tests, 5 shared access tests, 1 declaration check, 233 authorization checks, 19 tests per integration entry point, 6 authentication browser scenarios, 5 clinical browser scenarios, 72 HTTP registrations, 26 migrations, 8 web lint warnings and 40 formatting exceptions. Its browser counts are historical. The initial audit contained 1 high and 5 moderate advisories.
