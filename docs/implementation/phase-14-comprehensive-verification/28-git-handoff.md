# Git handoff

Branch `charles-dev-changes`, base `2b1e3977b05f941d758f6ef523542487402ca553`. The Phase 14 worktree includes benchmark and browser profiler edits that were present when the phase resumed. Review the groups before committing. These commands were prepared for the maintainer and were not executed.

## Modified files (16)

- `.github/workflows/ci.yml`
- `Dockerfile`
- `README.md`
- `apps/api/scripts/performance/http-benchmark.cjs`
- `apps/api/scripts/verify-auth-browser.cjs`
- `apps/api/test/runtime-environment.test.cjs`
- `apps/web/src/app/design.css`
- `apps/web/src/features/admissions/inpatient.tsx`
- `docs/implementation/IMPLEMENTATION_ROADMAP.md`
- `docs/implementation/phase-12-cicd-and-release-management/19-verification-report.md`
- `docs/production-readiness/09-defect-register.md`
- `docs/production-readiness/11-deployment-runbook.md`
- `docs/production-readiness/12-production-release-checklist.md`
- `infrastructure/verification/verify-https-release.sh`
- `pnpm-lock.yaml`
- `pnpm-workspace.yaml`

## Added files (35)

- `.github/workflows/performance.yml`
- `apps/api/scripts/profile-synthetic-browser.cjs`
- `docs/implementation/phase-14-comprehensive-verification/01-baseline.md`
- `docs/implementation/phase-14-comprehensive-verification/02-comprehensive-test-inventory.md`
- `docs/implementation/phase-14-comprehensive-verification/03-dependency-security-remediation.md`
- `docs/implementation/phase-14-comprehensive-verification/04-container-security-remediation.md`
- `docs/implementation/phase-14-comprehensive-verification/05-supply-chain-and-release-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/06-application-security-assessment.md`
- `docs/implementation/phase-14-comprehensive-verification/07-authentication-and-authorization-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/08-database-integrity-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/09-clinical-workflow-regression.md`
- `docs/implementation/phase-14-comprehensive-verification/10-financial-and-mpesa-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/11-inventory-and-procurement-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/12-audit-and-privacy-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/13-frontend-and-browser-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/14-accessibility-and-responsive-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/15-frontend-performance.md`
- `docs/implementation/phase-14-comprehensive-verification/16-load-testing-architecture-and-datasets.md`
- `docs/implementation/phase-14-comprehensive-verification/17-performance-and-capacity-results.md`
- `docs/implementation/phase-14-comprehensive-verification/18-database-and-background-job-performance.md`
- `docs/implementation/phase-14-comprehensive-verification/19-concurrency-and-reliability-verification.md`
- `docs/implementation/phase-14-comprehensive-verification/20-backup-and-restore-capacity.md`
- `docs/implementation/phase-14-comprehensive-verification/21-production-infrastructure-regression.md`
- `docs/implementation/phase-14-comprehensive-verification/22-server-sizing-and-resource-recommendations.md`
- `docs/implementation/phase-14-comprehensive-verification/23-original-defect-register-reconciliation.md`
- `docs/implementation/phase-14-comprehensive-verification/24-production-readiness-reassessment.md`
- `docs/implementation/phase-14-comprehensive-verification/25-staging-acceptance-checklist.md`
- `docs/implementation/phase-14-comprehensive-verification/26-independent-review.md`
- `docs/implementation/phase-14-comprehensive-verification/27-final-verification-register.md`
- `docs/implementation/phase-14-comprehensive-verification/28-git-handoff.md`
- `docs/implementation/phase-14-comprehensive-verification/PHASE_14_COMPLETION_REPORT.md`
- `docs/implementation/phase-14-comprehensive-verification/performance-summary.json`
- `infrastructure/performance/README.md`
- `infrastructure/performance/report-query-plans.sql`
- `infrastructure/performance/run-local-benchmarks.sh`

## Deleted files (0)

## Review and stage by concern

```bash
git add -- .github/workflows/ci.yml \
  Dockerfile \
  apps/api/test/runtime-environment.test.cjs \
  pnpm-lock.yaml \
  pnpm-workspace.yaml
git commit -m "fix(release): remediate Phase 14 dependency and verification defects"
```

```bash
git add -- apps/api/scripts/profile-synthetic-browser.cjs \
  apps/api/scripts/verify-auth-browser.cjs \
  apps/web/src/app/design.css \
  apps/web/src/features/admissions/inpatient.tsx \
  infrastructure/verification/verify-https-release.sh
git commit -m "fix(web): improve measured accessibility and browser verification"
```

```bash
git add -- .github/workflows/performance.yml \
  apps/api/scripts/performance/http-benchmark.cjs \
  infrastructure/performance/README.md \
  infrastructure/performance/report-query-plans.sql \
  infrastructure/performance/run-local-benchmarks.sh
git commit -m "test(performance): add reproducible Phase 14 synthetic benchmarks"
```

```bash
git add -- README.md \
  docs/implementation/IMPLEMENTATION_ROADMAP.md \
  docs/implementation/phase-12-cicd-and-release-management/19-verification-report.md \
  docs/production-readiness/09-defect-register.md \
  docs/production-readiness/11-deployment-runbook.md \
  docs/production-readiness/12-production-release-checklist.md \
  docs/implementation/phase-14-comprehensive-verification
git commit -m "docs: record Phase 14 verification and staging handoff"
```
