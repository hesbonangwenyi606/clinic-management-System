# Phase 8 completion report

**PHASE_08_LOCAL_COMPLETE**

The implementation closes the reproduced historical-period defect and improves manual payment idempotency, serialized allocation, amount conversion, consultation recovery and access to unresolved provider attempts. Local provider verification includes a loopback HTTP journey with a lost STK response, a delayed callback, a failed patient write and exactly-once completion on retry.

At the original Phase 8 checkpoint, the compiled-host run passed 34 Chromium milestones. The final normal Compose run passed 35 milestones with Mailpit, simulated Daraja and corrected patient receipt access. Provider evidence provenance, real sandbox acceptance and authorized resolution of permanent identity conflicts or unmatched funds remain open. The database retains original payments and receipts. Corrections affect outstanding balances and appear in their own reporting periods. Refund processing remains a financial and provider policy decision.

See the [baseline](01-baseline.md), [workflow audit](02-financial-workflow-audit.md), [verification](12-verification-report.md) and [independent review](14-independent-financial-software-review.md). Keep FIN-01 and FIN-02 open on the release roadmap until their remaining verification and acceptance criteria are met. Phase 9 has not started.

## Release decisions at the Phase 8 checkpoint

| Item                                                                 | Impact                                                                                                                                                             | Required decision                                                                                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permanent duplicate identity after confirmed payment                 | A payer can be charged while an ambiguous patient record blocks internal posting. Finance can see and retry the attempt once the underlying conflict is corrected. | Define which roles can associate a paid consultation with an existing patient and which documentary evidence they must capture.                            |
| Missing receipt, mismatched amount or unmatched external transaction | The worklist retains known attempts and conflict evidence. It has no statement import or workflow to assign unmatched funds.                                       | Adopt acceptable provider evidence and specify handling of unmatched funds and overpayments.                                                               |
| Financial reporting and refunds                                      | Correcting a posting reopens a balance and creates a dated internal movement. No cash or provider money return is recorded.                                        | Approve posting-date reporting, period close, expense corrections, write-offs and an external refund evidence process.                                     |
| Safaricom release acceptance                                         | Real callback delivery, STK-query evidence and provider operations remain unverified.                                                                              | Supply approved sandbox access and callback infrastructure, and review receipt provenance, timestamps, identifiers, callback-token handling and retention. |
| Runtime acceptance                                                   | Dependency audit still reports one high-severity production-path advisory.                                                                                         | Review the existing dependency finding through its roadmap release gate.                                                                                   |

The original review kept Phase 9 on hold pending developer review and hosted CI.

## Phase 8A follow-up

The permanent identity conflict now has an attributed existing-patient settlement action for accountants and administrators. The same worklist records official provider evidence, retains unapplied funds, and permits settlement after checkout correlation and evidence validation. Cash intake opens an unpaid visit through the existing consultation registration screen and hands billing to the established cash workflow. See the [Phase 8A implementation, verification and Git handoff](15-final-reconciliation-and-closeout.md). The preceding results describe the original Phase 8 checkpoint.

Both local PostgreSQL suites passed 22 tests each, live authorization passed 247 checks, and compiled-host and normal Compose Chromium runs passed 40 milestones each. Phase 9 can begin after developer review and successful hosted CI of the submitted revision. Production acceptance remains open.
