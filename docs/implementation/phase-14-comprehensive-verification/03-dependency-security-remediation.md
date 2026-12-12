# Dependency security remediation

The npm advisory registry was queried before and after the lockfile change on 2026-12-11 using Node 24.19.0 and pnpm 10.34.9.

| Check                                  | Starting lockfile       | Remediated lockfile |
| -------------------------------------- | ----------------------- | ------------------- |
| `pnpm audit --json`                    | Five moderate, one high | Five moderate       |
| `pnpm audit --prod --json`             | One high                | Zero advisories     |
| `pnpm audit --prod --audit-level high` | Failed on DeepmergeTS   | Passed              |
| `pnpm why -r deepmerge-ts`             | 7.1.5                   | 8.0.0               |

## DeepmergeTS

GHSA-ggr8-5vv4-36mx / CVE-2026-40345 affects releases below 8.0.0. The registry lists a 7.1.6 release within the affected range. Prisma 6.19.3 is the latest registry version in the 6.x line and its config package declares exactly 7.1.5. The audit identifies both the direct CLI development path and the production path through the Prisma Client peer. [Advisory](https://github.com/advisories/GHSA-ggr8-5vv4-36mx)

Production-only `pnpm deploy` independently reproduced the presence of `prisma`, `@prisma/config` and DeepmergeTS through this peer. The migration entry point actively executes the CLI on the maintenance network. Prisma imports the named `deepmerge` export for its local configuration loader. API and worker startup instantiate Prisma Client using the generated runtime artifacts. Source review found no request path to CLI config loading. The historical image scan confirmed package presence in the API/worker and migration artifacts.

The override targets the single dependency edge `@prisma/config@6.19.3>deepmerge-ts` and pins the first fixed version. The rest of the Prisma toolchain stays on 6.19.3. Prisma 6 schema generation, schema validation and the filtered API build passed with the isolated override candidate. A production-only deployment materialized 8.0.0, and the shared checkout passed frozen installation. All 33 historical migrations applied to disposable PostgreSQL. The standard suite passed 29/29, and the full suite passed 29/29 on an isolated rerun after an earlier SMTP retry assertion failed. See the final register for the initial and rerun evidence and the container report for image results. Preserve both the production audit and immutable candidate-image gates. Reassess the override when a compatible Prisma maintenance release adopts the fix.

## Remaining advisories

All five post-change advisory rows follow the API development dependency `@nestjs/cli@11.0.24`. The CLI runs at build time. Its dependency subtree is excluded from the API and web production-only deploys. The dedicated migration image takes an API deploy with development packages and consequently retains the subtree. The migration entry point uses Prisma, PostgreSQL tooling and the bootstrap runner. The reviewed path does not invoke Nest CLI. Current local registry classification is moderate.

| Advisory            | Installed path below the Nest CLI | Advisory fix range |
| ------------------- | --------------------------------- | ------------------ |
| GHSA-3g3m-2fjr-6pw4 | `glob@13.0.6`                     | `>=13.0.7`         |
| GHSA-qxr8-q827-836c | `glob@13.0.6`                     | `>=14.0.6`         |
| GHSA-c6wh-w8c3-cv3g | `glob@13.0.6`                     | `>=14.0.6`         |
| GHSA-g3hv-75wg-m249 | `glob@13.0.6 > minimatch@10.2.6`  | `>=11.0.1`         |
| GHSA-c859-jr93-m5j4 | `glob@13.0.6 > minimatch@10.2.6`  | `>=11.0.8`         |

The latest version on the Nest CLI 11.x line still pins glob 13.0.6. Glob 13.0.7 is compatible by release series, but some findings require glob 14 and minimatch 11. The build owner should verify a compatible CLI release or a narrower migration dependency assembly before changing those pins. The branch security workflow runs the all-dependency audit and will still fail on the five reported findings. Security-owner approval is required for any exception to the existing mandatory gates. Operating-system and embedded-binary exposure is assessed separately in the container report.

Raw npm JSON is in `/tmp/cms14-security/audit-current.json`, `audit-prod-current.json`, `audit-patched.json` and `audit-prod-patched.json` on the verification machine. `pnpm outdated --recursive --format json` ran with registry warnings and was used only for discovery. Individual `pnpm view` queries established the Prisma and DeepmergeTS versions above.

## Follow-up lockfile verification

The December 12 audit reproduced five moderate findings on the earlier worktree. Nest CLI 11.0.24 still declared glob 13.0.6. The scoped Nest CLI override resolves glob 14.0.8 with minimatch 11.0.12. The registry then reported two moderate findings through TypeScript ESLint's separate `typescript-estree` dependency. A second scoped override resolves its minimatch dependency to 11.0.12. The exact resulting lockfile passed `pnpm install --frozen-lockfile` and `pnpm audit --json` returned zero findings across all severities. Hosted audit and the exact candidate image scan remain separate release evidence. [glob 14.0.8 release](https://github.com/isaacs/node-glob/releases/tag/v14.0.8)
