# Final release candidate verification

## Identity and scope

The branch was `charles-dev-changes` at `9fc1760e015b63f91b80196b4775b7e1d8ca1cd1`. Git status initially showed two existing documentation changes in the roadmap and verification register. Both were retained. GitHub reported success on that exact SHA for [validation](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/48943561002) (nine jobs) and [source security](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/48943560960) (two jobs). There is no hosted result for the uncommitted changes.

All builds used the base SHA in the OCI revision label and a separate `local-` version plus SHA-256 input fingerprint. The local digests below are the test identities. The base commit alone cannot reproduce them. The SHA-256 of the runtime source delta was `0211fb624c8b65fe1659fc97edf5dc9610fb1eabeed70dad3b32dad886ad6a00`. Recompute on the original working tree with the command below. The API and migration build preceded further web styling, test and harness edits. Their runtime sources did not change after the build.

```bash
git diff 9fc1760 -- Dockerfile apps/api/prisma/production-grants.sql \
  apps/api/scripts/migrate-production.cjs apps/api/src/reports/operational-reports.service.ts \
  apps/web/src/app/design.css | sha256sum
```

| Artifact       | Local immutable reference                                                              | Input manifest SHA-256                                             |
| -------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| API and worker | `cms14a-rc@sha256:72e8c458ba9132c9d09a7e437c037487c0944c8e12ffc5d97e0192edcb0943c9`    | `b89c9142291d564a5029a639635d6b7359b570c0b3ee2f5b8e08f9a960dcc703` |
| Migration      | `cms14a-rc@sha256:1ef22a3984bdb6d92a97f19439324fb3a8f700a708f141582b519380e4c6e146`    | `b89c9142291d564a5029a639635d6b7359b570c0b3ee2f5b8e08f9a960dcc703` |
| Web            | `cms14a-final@sha256:99179c54afa66dd7334d1364af33f71425ff07f3b26f14d0b70af8f3ac94a71e` | `d25ea0d54dca2990ce0b7f2c676a08f555d80cda3b8577293072885ad06b5188` |

## Local reproduction

Use new local tags on a host with sufficient Docker storage. These commands do not publish. The input index covers tracked workspace sources at build time. Private `/tmp/c14a/*.inputs` files record individual checksums. Rebuild all three together from the reviewed commit before publication. Use the new digests when repeating the checks.

```bash
set -euo pipefail
work=$(mktemp -d)
repo="cms14a-$(openssl rand -hex 6)"
git ls-files -z Dockerfile .dockerignore .node-version .prettierrc package.json \
  pnpm-lock.yaml pnpm-workspace.yaml turbo.json apps packages | xargs -0 sha256sum > "$work/inputs"
fingerprint=$(sha256sum "$work/inputs" | cut -d' ' -f1)
for target in production-migrate api web; do
  docker buildx build --load --platform linux/amd64 --target "$target" \
    --build-arg NEXT_PUBLIC_API_URL=/ --build-arg VCS_REF="$(git rev-parse HEAD)" \
    --build-arg VERSION="local-$fingerprint" --label "cms.local.inputs=$fingerprint" \
    --tag "$repo:$target" .
done
npm pack axe-core@4.10.3 --ignore-scripts --pack-destination "$work"
tar -xOzf "$work/axe-core-4.10.3.tgz" package/axe.min.js > "$work/axe.min.js"
mapfile -t images < <(docker inspect --format '{{index .RepoDigests 0}}' "$repo":{api,web,production-migrate})
CMS_TEST_FRONTEND_AXE_PATH="$work/axe.min.js" \
  bash infrastructure/verification/verify-https-release.sh "${images[@]}"
node --test --test-isolation=none test/release-manifest.test.cjs \
  test/deployment-safety.test.cjs test/host-recovery.test.cjs
CMS_RECOVERY_HTTP_SMOKE=true bash infrastructure/verification/start-recovery-fixtures.sh
```

## Results and boundaries

The first rebuilt web image `cms14a-rc@sha256:2a89f2f73ff796656bc7db84b063bc1b17c8ceb0a1f88c2abb8c81530b154fe9` passed all 50 HTTPS Chromium milestones and all four edge checks. It also passed direct response-header and ordered restart checks. The latter preserves container identities and migration and account counts. The second web build incorporates additional gradient and dialog corrections from manual review. Use [the security register](29-final-container-security-disposition.md) for artifact eligibility and [the accessibility report](30-accessibility-remediation-closeout.md) for coverage.

The [CI workflow](../../../.github/workflows/ci.yml) describes dependencies for `pnpm test:integration`, `pnpm test:integration:full` and `pnpm verify:access`. Local fixtures used random loopback ports and independently verified, fresh PostgreSQL 16.16 databases ending in `_test` with `CMS_TEST_DATABASE=true`. Standard and full each passed 29/29 with no skips (49.3 and 55.3 seconds). The financial, clinical, concurrency and authorization assertions were preserved. The separate live authorization suite passed 276/276 including 55 confidentiality and 27 audit/privacy checks. Release tests passed 24/24. See `/tmp/c14a/{standard,full,access,release}`.

An initial rehearsal lacked rclone and the host had PostgreSQL 18 clients. Using the CI checksum-pinned rclone 1.71.2 and PostgreSQL 16.16 clients from the pinned image, encrypted recovery passed all 27 milestones including runtime grants, restored API checks and failure cases (`/tmp/c14a/recovery2`). The earlier [medium read-load recovery](20-backup-and-restore-capacity.md) remains separate. The normal Docker HTTP run already passed 50/50 during Phase 14 on its earlier artifacts. It was not repeated or counted as current HTTPS evidence.

These isolated fixtures do not authenticate a published release, verify a server reboot, exercise real provider credentials or authorize deployment. The local source audit and branch security job cannot substitute for a passing immutable artifact scan. Keep the mandatory authenticated publication, manifest, attestation, deployment and rollback requirements.

## Final HTTPS result

The exact three references above passed the checked-in launcher with exit status zero. The scans and Docker inspection identify user `node` for all three targets. The isolated database was provisioned, migrated and bootstrapped. Explicit positive and negative SQL checks passed for API and worker and verified read-only backup access. The worker reached healthy state. Chromium passed 50/50, including secure cookie, role switching, clinical, prescription, portal, financial, CSV and PDF journeys. All four edge checks passed, including the added external metrics 404 assertion. The forged-header test admitted 20 and limited four requests. Direct web runtime headers passed. Ordered stop and recorded-release startup preserved container IDs and migration and user counts. This was a service restart on the local host.

The first and final logs are `/tmp/c14a/cms14a-rc.log` and `/tmp/c14a/final.log`. See [final scan and SBOM checksums](29-final-container-security-disposition.md#evidence-checksums). Attestation verification remains mandatory. No publication or deployment command was run.
