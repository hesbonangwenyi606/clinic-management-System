# Phase 14A closeout and Git handoff

| Decision | Verdict                              | Evidence and remaining boundary                                                                                                                                                                                                                  |
| -------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Phase 12 | `PHASE_12_PARTIALLY_COMPLETE`        | Local manifest, deployment safety and recovery checks passed. Authenticated publication, attestation-led promotion and rollback remain open.                                                                                                     |
| Phase 14 | `PHASE_14_PARTIALLY_COMPLETE`        | Report correctness, role-based workloads, restricted migration, browser regression and image triage have local evidence. Remaining scanner findings, specialist acceptance and representative whole-stack capacity and recovery prevent closure. |
| Staging  | `READY_FOR_STAGING_PREPARATION_ONLY` | The owner can plan a restricted synthetic environment. No security approval, release authorization or deployment is recorded.                                                                                                                    |

The [weighted reassessment](24-production-readiness-reassessment.md) is **70.13/100**. The [defect register reconciliation](23-original-defect-register-reconciliation.md) preserves all 33 IDs and original severities. The [verification register](27-final-verification-register.md) separates old evidence from the [local image set](33-final-release-candidate-verification.md). Use the [staging checklist](25-staging-acceptance-checklist.md) only after authorization. Clinical use, real data and live provider calls remain out of scope.

## Working tree and commands

Base `9fc1760e015b63f91b80196b4775b7e1d8ca1cd1` on `charles-dev-changes`. The initial roadmap and verification register edits are included in the documentation group. No staged changes, commits, pushes, publications or deployments were made. The following is the complete file inventory grouped by proposed commit. Each path is modified except the two new mixed benchmark scripts and six new reports numbered 29–34. No files were deleted. Keep raw artifacts, secrets, scanner databases and machine logs out of Git.

Run these commands only after review and explicit authorization. Start with an empty index and inspect staged diffs. Re-run hosted validation and security on the resulting commit. Require fresh image digests, mandatory security gates, signed evidence and owner authorization before promotion.

```bash
git status --short
git diff --check
pnpm install --frozen-lockfile
pnpm check

git add -- Dockerfile \
  apps/api/prisma/production-grants.sql \
  apps/api/scripts/migrate-production.cjs \
  infrastructure/verification/verify-edge.sh \
  infrastructure/verification/verify-https-release.sh
git diff --cached --check
git diff --cached
git commit -m "fix(release): apply restricted grants through Prisma and verify private ingress"

git add -- apps/api/scripts/profile-synthetic-browser.cjs \
  apps/web/src/app/design.css
git diff --cached --check
git diff --cached
git commit -m "fix(web): improve theme contrast and exercise keyboard scrolling"

git add -- apps/api/scripts/performance/report-benchmark.cjs \
  apps/api/src/reports/operational-reports.service.ts \
  apps/api/test/workflow.integration.cjs \
  infrastructure/performance/run-local-benchmarks.sh \
  apps/api/scripts/performance/mixed.cjs \
  apps/api/scripts/performance/process-probe.cjs
git diff --cached --check
git diff --cached
git commit -m "perf(api): project bounded patient flow and exercise mixed staff workloads"

git add -- docs/implementation/IMPLEMENTATION_ROADMAP.md \
  docs/implementation/phase-12-cicd-and-release-management/19-verification-report.md \
  docs/implementation/phase-14-comprehensive-verification/17-performance-and-capacity-results.md \
  docs/implementation/phase-14-comprehensive-verification/22-server-sizing-and-resource-recommendations.md \
  docs/implementation/phase-14-comprehensive-verification/23-original-defect-register-reconciliation.md \
  docs/implementation/phase-14-comprehensive-verification/24-production-readiness-reassessment.md \
  docs/implementation/phase-14-comprehensive-verification/25-staging-acceptance-checklist.md \
  docs/implementation/phase-14-comprehensive-verification/27-final-verification-register.md \
  docs/implementation/phase-14-comprehensive-verification/PHASE_14_COMPLETION_REPORT.md \
  docs/production-readiness/12-production-release-checklist.md \
  docs/implementation/phase-14-comprehensive-verification/29-final-container-security-disposition.md \
  docs/implementation/phase-14-comprehensive-verification/30-accessibility-remediation-closeout.md \
  docs/implementation/phase-14-comprehensive-verification/31-patient-flow-performance-remediation.md \
  docs/implementation/phase-14-comprehensive-verification/32-mixed-workload-and-capacity-verification.md \
  docs/implementation/phase-14-comprehensive-verification/33-final-release-candidate-verification.md \
  docs/implementation/phase-14-comprehensive-verification/34-phase-14a-closeout-and-git-handoff.md
git diff --cached --check
git diff --cached
git commit -m "docs: reconcile Phase 14A evidence and staging prerequisites"

git status --short
```

## Measured handoff boundary

[Ten simulated staff](32-mixed-workload-and-capacity-verification.md#capacity-decision) sustained 30 minutes without rate limits or unexpected failures. Both higher stages reached shared network limits. The [six remaining vulnerabilities](29-final-container-security-disposition.md) still trigger the release gate. The [final HTTPS checks](33-final-release-candidate-verification.md#final-https-result) and [accessibility observations](30-accessibility-remediation-closeout.md#final-https-result) support engineering review. They do not authorize Phase 15.
