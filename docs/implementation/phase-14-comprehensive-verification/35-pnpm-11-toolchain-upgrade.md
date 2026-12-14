# pnpm 11 toolchain upgrade

The starting point was clean `charles-dev-changes` at `780085079165fc024d206fa040780fb95db438fa`. Results below apply to local changes on that base. Historical reports retain the versions actually tested.

## Compatibility decisions

- Node stays at 24.19.0 with engine range `>=24.19.0 <25`. Corepack reads the exact root `packageManager` pin. The pnpm engine moves with it from 10.34.9 to 11.23.0. Run `corepack enable`, `corepack install`, `node -v` and `pnpm -v` at the root.
- See the [official migration notes](https://github.com/pnpm/pnpm/releases/tag/v11.0.0) and [11.23.0 changes](https://github.com/pnpm/pnpm/releases/tag/v11.23.0). There was no project .npmrc to migrate. Use it only for registry or authentication settings. Keep project policy in pnpm-workspace.yaml and use the pnpm*config* prefix for environment settings.
- The v11 SQLite store has its own index. The first local install can require relinking generated modules. Interactively confirm the generated directory replacement or start in a clean checkout. Frozen installs can still need registry metadata for policy checks. Retain release-age checks and strict build review. No new trust exemptions.
- `allowBuilds` replaces `onlyBuiltDependencies`. Retain the two previous approvals for esbuild and @prisma/engines. Explicitly decline previously skipped hooks for core-js, msgpackr-extract, prisma and @prisma/client. Generate the client explicitly. Reassess new hooks individually.
- The original v9 lockfile has SHA-256 `c6e95cc54017d74fda2314227ecfffa38f690f77b22a17cae43e53dde87e523f`. Both apps still resolve @cms/access through workspace links. Preserve all six overrides including @prisma/config@6.19.3 to deepmerge-ts 8.0.0.
- CI, performance, release and security workflows use the manifest-driven setup action and .node-version. Include both policy and package manager inputs in the setup-node cache key because the lockfile alone does not distinguish these stores. No hosted result for this worktree.
- Docker checks Corepack against the engine pin. Keep the store path consistent for pre-run dependency checks and serialize cache writers. Filtered Turbo builds and injected pnpm deploy remain distinct from optional Turbo pruning. API and web use production dependencies. Migration includes CLI and bootstrap dependencies. Compose selects targets or built images and has no separate package manager pin.
- Next 15 uses `next start` with the production deployment and compiled .next directory. The repository does not enable Next's optional standalone output mode. Verify the actual release runtime without changing its packaging model.

## Local evidence

The first cold installs timed out during registry downloads. The workspace limits parallel registry transfers to eight with a 900000 ms per-request timeout. Docker also caches registry metadata separately from the store. Neither setting relaxes integrity checks. Both host and BuildKit verified policy for all 737 entries.

- `pnpm audit --json` returned zero across all severities, matching the previous source audit.
- `node --test test/*.test.cjs` passed all 24 deployment safety, host recovery and release manifest checks outside the restricted subprocess sandbox.
- The [existing image disposition](29-final-container-security-disposition.md) remains in force. No exceptions, release publication, deployment or approval are part of this change.

### Reproduction and results

```sh
node -v
pnpm -v
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:validate
pnpm check
git diff --check
pnpm audit --json
pnpm audit --prod --audit-level high
node --test test/*.test.cjs
out=$(mktemp -d)
for name in api web; do
  pnpm exec turbo prune "@cms/$name" --docker --out-dir="$out/$name"
  (cd "$out/$name/json" && pnpm install --frozen-lockfile --lockfile-only)
done
```

- The clean relink and repeat frozen install passed. No lockfile regeneration, version changes to application packages, importer changes or dependency resolution differences. Prisma 6.19.3 generation and validation passed. Turbo forced all 11 tasks without cached results, including Nest and Next compilation, 78 API tests, eight web tests, five access tests and one declaration check. The production-only high audit also passed.
- Turbo 2.11.13 produced the expected two-project subsets plus root. Offline checks lacked registry metadata. Online frozen checks passed for both pruned manifests (506 API and 382 web lock entries). For a separate standalone probe, copy the pruned web lockfile into its full directory, run a frozen install there and run `NEXT_PRIVATE_STANDALONE=1 NEXT_PUBLIC_API_URL=/ pnpm --filter @cms/web run build`. Next 15.5.29 emitted a traced apps/web/server.js under .next/standalone. The private switch was confined to this probe.
- Using the disposable PostgreSQL and Mailpit configuration from the validation workflow, confirm the actual database name ends in `_test`, set `CMS_TEST_DATABASE=true` and disable providers. On fresh independent fixtures run `pnpm db:deploy` before each suite. Standard `pnpm test:integration` and `pnpm test:integration:full` each passed 29/29 with no skips. Against a running compiled test API, `pnpm verify:access` passed 276/276 including 55 confidentiality and 27 audit/privacy checks. `bash infrastructure/verification/verify-dependency-recovery.sh` passed 11 milestones including a worker kill, stalled-job recovery, duplicate prevention and graceful shutdown.
- Local private temporary evidence under `/tmp/p1123` includes retry.log, refreeze, generate, validate, check, online-api, online-web, standalone-build, standard, full, access, recovery, release and audit.json. These files are ephemeral and excluded from the handoff.

### Image verification

Build each linux/amd64 target sequentially on a disposable host with Docker, the pinned supporting images and Chromium. Use a unique local tag prefix and preserve the exact dirty input inventory separately. No tag is pushed.

```bash
set -eu
out=$(mktemp -d)
tag="cms-local-$(date +%s)"
git ls-files -z Dockerfile .dockerignore .node-version .prettierrc package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json apps packages | xargs -0 sha256sum > "$out/inputs"
hash=$(sha256sum "$out/inputs" | cut -d' ' -f1)
for target in api production-migrate web; do
  docker buildx build --platform linux/amd64 --load --target "$target" \
    --build-arg NEXT_PUBLIC_API_URL=/ --build-arg VCS_REF="$(git rev-parse HEAD)" \
    --build-arg VERSION="local-$hash" --label "cms.local.inputs=$hash" -t "$tag:$target" .
  docker inspect --format '{{.Id}} {{.Config.User}}' "$tag:$target"
  docker save --platform linux/amd64 -o "$out/$target.tar" "$tag:$target"
  trivy image --input "$out/$target.tar" --scanners vuln --list-all-pkgs --format json --output "$out/$target.json"
  trivy convert --format cyclonedx --output "$out/$target.cdx" "$out/$target.json"
done
mapfile -t refs < <(docker inspect --format '{{index .RepoDigests 0}}' "$tag:api" "$tag:web" "$tag:production-migrate")
bash infrastructure/verification/verify-https-release.sh "${refs[@]}"
```

Local input inventory SHA-256 was `6629418ca2e362a1671441f45b1c002f644d67f578ca2473ac82885629e45edc`. The base commit label alone cannot identify these uncommitted inputs. Scans used the Trivy 0.76.2 container with the same database snapshot as report 29 (2026-12-13 07:11 UTC) for a controlled comparison. The commands above allow the CLI to refresh its database for a subsequent candidate. Reporting a scan does not authorize promotion.

All three BuildKit targets succeeded after a pause for disk headroom. Each uses the non-root node account. The API image reported UID 1000 and Node v24.19.0. The checked-in HTTPS launcher received the three immutable references. No substitute bind-mounted packages were used.

| Local target       | Image identity                                                            | Distinct scanned name/version pairs | High / critical before → after |
| ------------------ | ------------------------------------------------------------------------- | ----------------------------------: | ------------------------------ |
| api (also worker)  | `sha256:e3f7d14243b5dbaf0b8009c0f565cbb260e3b87882b42d3ebe6667cff33c5afd` |                                 277 | 8 / 1 → 8 / 1                  |
| production-migrate | `sha256:788b24a68ba2e62ad651f46d0ad6c3dba6d329f3c928fef1e476379c3c1649f5` |                                 566 | 8 / 1 → 8 / 1                  |
| web                | `sha256:b9ad23fc3160d627d54453072b3f36a12af88f076961d5e3f345e63dfffce39d` |                                 157 | 8 / 1 → 8 / 1                  |

Compared with the Phase 14A final web and RC migration and API images, the sets of scanned package names and versions and the counts by vulnerability ID, package, version and severity matched exactly. The six distinct high/critical IDs on every image remain CVE-2023-45853 (critical), CVE-2026-41992, CVE-2026-54369, CVE-2026-16742, CVE-2025-69720 and CVE-2026-9538. See report 29 for package mapping and owner review. Image IDs, histories, JSON scans and CycloneDX SBOMs use `/tmp/p1123/cms-p1123-<target>` with .id, .history, .json and .cdx suffixes. The manifest input list is cms-p1123.inputs.

Production publication remains subject to the unchanged vulnerability and attestation gates. Run hosted validation and security on the eventual committed revision. Earlier hosted passes cannot validate these workflow edits.

The checked-in launcher exited zero (`/tmp/p1123/https-final`). Production migrations, grants, bootstrap, restricted API and worker operations and the read-only backup login passed on a disposable synthetic database. API, worker, web and Nginx became healthy. Chromium passed 50/50 milestones. All four edge groups passed, covering TLS and routing, origin and header policy, spoofed forwarding headers (20 accepted and four throttled), and private network isolation. Runtime web headers passed. Recorded-release stop/start preserved container IDs, migrations and accounts. The final repeat of `pnpm check` passed 11/11 with five cache hits. This verifies local toolchain compatibility only.
