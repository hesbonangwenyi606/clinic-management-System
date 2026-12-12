# Phase 14 implementation and verification report

| Gate     | Verdict                              |
| -------- | ------------------------------------ |
| Phase 12 | `PHASE_12_PARTIALLY_COMPLETE`        |
| Phase 14 | `PHASE_14_PARTIALLY_COMPLETE`        |
| Staging  | `READY_FOR_STAGING_PREPARATION_ONLY` |

## A. Executive summary

Local application regression, authorization, signed recovery rehearsal and representative read probes produced reproducible evidence. A scoped dependency override cleared the recorded high-severity production dependency advisory, and a local workflow change addresses the Ubuntu PostgreSQL client installation failure. Candidate image security disposition, sustained workload acceptance, complete accessibility and recovery under representative traffic remain open. The restricted synthetic deployment gate remains closed.

## B. Starting state

The starting branch was `charles-dev-changes` at `2b1e3977b05f941d758f6ef523542487402ca553`. Authenticated CI showed two failed runs for that revision. Eight validation jobs passed, including compiled-host Chromium; the encrypted recovery job failed at PostgreSQL 16 client installation. The dependency audit found one high and five moderate advisories. The worktree was already modified. The host was shared and memory-constrained. [Baseline](01-baseline.md)

## C. Security remediation

The scoped override replaces DeepmergeTS 7.1.5 with 8.0.0 only below Prisma configuration 6.19.3. Prisma stayed on the pinned maintenance release. The production dependency audit recorded zero advisories after the change and the all-dependencies audit still recorded five moderate advisories. Image vulnerability findings and attestations govern candidate release eligibility. Defensive checks and the fixture correction preserved the original assertions. [Dependencies](03-dependency-security-remediation.md), [images](04-container-security-remediation.md), [application security](06-application-security-assessment.md)

## D. Application verification

The baseline local suites passed 29 standard and 29 full integration assertions, 276 live authorization assertions and two distributed limiter checks. Existing regression covers clinical history, bed occupancy, payment/reversal invariants, simulated reconciliation, stock, privacy and audit rollback. Case-level coverage and pending workflows are in the [test inventory](02-comprehensive-test-inventory.md) and [verification register](27-final-verification-register.md).

## E. Frontend verification

Compiled-host Chromium passed the 50 established milestones. Axe and viewport profiling found actionable contrast and focus concerns. The browser, accessibility and lab-performance reports distinguish baseline measurements from targeted reruns and remaining manual work. [Browser](13-frontend-and-browser-verification.md), [accessibility](14-accessibility-and-responsive-verification.md), [frontend performance](15-frontend-performance.md)

## F. Performance testing

The medium fixture contained 10,000 patients, 50,000 visits and 100,000 audit records in a 117,308,439-byte database. Three-second HTTP scheduling windows at concurrency 5 and 10 measured direct loopback reads. All 81 mixed attempts and 90 audit attempts succeeded in the latest medium run. Patient flow reached 4.13 seconds p95 at 10 clients. Search and pharmacy warmup throttling left gaps. An earlier flow sample recorded eight unexpected errors. [Harness and datasets](16-load-testing-architecture-and-datasets.md), [results](17-performance-and-capacity-results.md)

## G. Database performance

The existing arrival index and bounded report checks remain in place. One API and one worker budget up to 12 Prisma connections plus monitoring, backup, migration, and reserved recovery headroom. Short service samples peaked at six to seven observed connections for the cited runs. More measurement is needed to separate query, hydration, serialization and concurrent execution costs. [Database and jobs](18-database-and-background-job-performance.md)

## H. Background jobs

Integration and the established recovery tooling exercise durable reconciliation and encrypted outbox handling with simulated providers. Redis coordination passed its two-instance checks. Sustained throughput, age of oldest pending work and queue depth under representative traffic remain unmeasured. [Background jobs and limits](18-database-and-background-job-performance.md)

## I. Reliability

Concurrency tests cover protected PostgreSQL invariants. Local release-mechanics tests passed. Recovery and monitoring evidence is recorded by fixture and must be repeated under representative mixed traffic. [Concurrency and reliability](19-concurrency-and-reliability-verification.md), [infrastructure](21-production-infrastructure-regression.md)

## J. Backup and restore

The small signed encrypted rehearsal passed 27 milestones. Its 74.3-second full runtime includes synthetic setup and validation, with about four seconds for backup plus fixture transfer. Medium data under application load, offsite service characteristics and production recovery objectives remain unverified. [Backup capacity](20-backup-and-restore-capacity.md)

## K. Server sizing

Use 4 vCPU / 8 GiB as the starting fixture for a controlled sizing trial and compare 8 vCPU / 16 GiB if worker, monitoring and backup reduce headroom. The short probe cannot establish a minimum production size. Measure database, WAL, logs, images, retained rollback artifacts and backup working space before choosing storage. [Sizing and scaling triggers](22-server-sizing-and-resource-recommendations.md)

## L. Release verification

Manifest validation, deployment safety and host recovery tests passed locally. Authenticated immutable publication and promotion, exact candidate security and hosted proof of the remediated revision remain release requirements. [Supply chain](05-supply-chain-and-release-verification.md)

## M. Original defect reconciliation

All 33 original issues are mapped to present source, evidence, owner, status and residual work. The original register remains historical. [Reconciliation](23-original-defect-register-reconciliation.md)

## N. Readiness reassessment

The original weighted score of 42.16/100 rises to 69.88/100 using the same category weights and anchors. Production and candidate release gates override this engineering judgment. [Scoring](24-production-readiness-reassessment.md)

## O. Independent review

Separate agents reviewed release and recovery, application security and dependencies, and frontend quality. The security review identified a test-fixture permission issue under restrictive umask. The frontend review identified demonstrable accessibility issues. Clinical, finance and final independent release signoff remain outstanding. [Review](26-independent-review.md)

## P. Verification register

The [verification register](27-final-verification-register.md) lists observed runs, counts, timings and pending acceptance.

## Q. Remaining blockers

- Engineering requires complete final-image and frontend evidence, representative sustained performance and recovery under load.
- Release requires candidate image security disposition, hosted verification and authenticated immutable publication, promotion and rollback.
- Staging requires approved infrastructure, private access, TLS, offsite backup, notification ownership and witnessed deployment and reboot.
- Clinical production requires clinical, financial, privacy, regulatory and organizational acceptance before processing real data.

## R. Phase 15 handoff

The [staging checklist](25-staging-acceptance-checklist.md) records infrastructure, access, DNS and TLS, notification recipients, backup custody, synthetic account setup, operational rehearsal and external acceptance. Phase 15 remains pending.

## S. Git handoff

The [Git handoff](28-git-handoff.md) records the exact unstaged path list and reviewable staging and commit commands. No commit, push or deployment was performed.

## T. Verdict basis

Phase 12 remains partially complete because authenticated release validation and candidate clearance are outstanding. Phase 14 remains partially complete because core local evidence, including sustainable workload verification, representative recovery under load and complete browser accessibility and final-image regression, does not yet meet the completion criteria. Staging preparation can proceed while deployment remains gated.
