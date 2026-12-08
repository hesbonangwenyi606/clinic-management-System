# Verification report

## Passed

- `pnpm install --frozen-lockfile` — passed, Node `v24.19.0`, pnpm `10.34.9`.
- `pnpm db:generate` and `pnpm db:validate` — passed.
- `pnpm check` — passed; Turbo reported 11 tasks successful. API unit tests: 73 passed; shared access tests: 5 passed; declaration verification: 1 passed; frontend suite: 8 test cases across 2 files. Production web and API builds, lint and type checks passed. Prettier reported the 24 preserved legacy formatting exceptions.
- `bash apps/api/scripts/verify-auth-browser.sh` — passed all 50 browser milestones in 3m43s on a fresh synthetic PostgreSQL `_test` database. All 33 historical migrations applied. The API and worker used the synthetic Daraja fixture. This rerun resolved the prior fixture-count mismatch on the compiled host target.
- `docker compose -p cms-ci-config -f compose.prod.yaml config --quiet` with synthetic paths, domain, subnet and digest-shaped image references — passed.
- `node --test test/release-manifest.test.cjs test/deployment-safety.test.cjs` — passed after manifest trust policy and deployment compatibility tests were updated.
- `bash -n infrastructure/deployment/*.sh apps/api/scripts/verify-auth-browser.sh` and YAML parsing via Python PyYAML — passed.
- `pnpm exec prettier --check .github/workflows/*.yml .github/dependabot.yml` — passed.
- `git diff --check` — passed after final workflow/test/documentation changes.

## Failed or incomplete

- `pnpm audit --prod --audit-level high` — reports one high advisory: `GHSA-ggr8-5vv4-36mx`, `deepmerge-ts@7.1.5`, reached through `apps/api > @prisma/client > prisma > @prisma/config`. Patched versions are `>=8.0.0`; no override was attempted because compatibility with the pinned Prisma 6 configuration was not established. The release workflow's high-severity gate remains blocking.
- `docker buildx build --platform linux/amd64 --target web ... --load` — compilation and production dependency assembly completed, but image export failed with `no space left on device`. Docker storage showed 8.5 MB free and the root filesystem at 100%. No pruning was done because the shared Docker cache belongs to the developer environment and only broad cache reclamation was available.
- A first fresh browser run passed 49 milestones but failed the worker reconciliation case because its process lacked the Daraja fixture hook. This defect was fixed; the subsequent complete 50-milestone rerun passed.
- `pnpm format:check` rerun after `pnpm check` passed encountered `spawnSync .../node EPERM` when run concurrently with other activity. The aggregate `pnpm check` itself passed the format gate.
- `actionlint` is not installed. YAML syntax was parsed, but this is not equivalent to actionlint or a hosted GitHub Actions run.
- GitHub hosted CI lookup could not reach GitHub. Trivy, standard/full integration suites, `verify:access`, distributed limits, image scans/runtime checks, Docker Compose/Nginx HTTPS, production database privilege checks, migration container behavior and rollback end-to-end behavior were not run.

The Docker build attempted only a local web image and did not publish. Test fixtures used synthetic values. No production infrastructure was accessed.
