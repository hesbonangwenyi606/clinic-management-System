# Phase 1 baseline

The checkout was on `main`, one commit behind `origin/main`, at `d3f90784a94ad20da5c1183a79c880b963d1ea74`. Git reported no tracked edits and three untracked paths, `.idea/`, `docs/` and `pnpm-workspace.yaml`. The pre-existing workspace file already listed the approved globs. The audit is preserved under [production-readiness](../../production-readiness/PRODUCTION_READINESS_REPORT.md).

The root used npm workspaces and one npm lockfile. It ran API and web type checks and builds sequentially, and used concurrently for development. The workspaces were `@cms/web` (Next App Router), `@cms/api` (Nest, Prisma and PostgreSQL), and `@cms/access` (CommonJS with handwritten declarations). Both apps depended on `@cms/access` through a wildcard. Docker and CI used floating Node 22 tags and npm. Local tools were Node 24.19.0, npm 11.17.0 and pnpm 12.18.0.

| Command                                                                                 | Result                                          | Wall time |
| --------------------------------------------------------------------------------------- | ----------------------------------------------- | --------: |
| `git status --short --branch`, `git rev-parse HEAD`, `git diff --check`                 | PASS, no tracked diff                           |      <1 s |
| `NEXT_TELEMETRY_DISABLED=1 npm run typecheck`                                           | PASS, both apps                                 |    6.16 s |
| `NEXT_TELEMETRY_DISABLED=1 npm test`                                                    | PASS, 3 test files                              |    9.04 s |
| `cd apps/api && node --test --test-isolation=none --test-reporter=spec test/*.test.cjs` | PASS, 60 individual tests                       |    2.21 s |
| `NEXT_TELEMETRY_DISABLED=1 npm run build`                                               | PASS, both apps, web shell 132 kB first-load JS |   38.00 s |
| `npm exec --workspace @cms/api -- prisma validate` with synthetic loopback URL          | PASS                                            |    3.12 s |
| `npm audit --json --fetch-retries=0`                                                    | FAIL, 5 high and 5 moderate dependency entries  |   17.73 s |
| `npm audit --omit=dev --json --fetch-retries=0`                                         | FAIL, 5 high and 1 moderate dependency entries  |    3.38 s |

The full audit flagged Nest CLI, Prisma, Prisma config, deepmerge-ts, effect, glob, minimatch, Next, PostCSS and Terser. The production report flagged Prisma, Prisma config, deepmerge-ts, effect, Next and PostCSS. Registry access initially failed with sandbox DNS and succeeded on the approved retry. Dedicated ESLint and Prettier commands were absent. Baseline PostgreSQL integration, live provider calls, container runtime and browser tests were not run. No database URL from a developer environment was used.
