# Production release checklist

A check is complete only when the named owner has recorded dated evidence for the release digest and environment. Current entries are open.

| Requirement | Owner | Verification method | Status |
|---|---|---|---|
| Scope and tenant isolation | Clinic owner and security | Single isolated app/database per clinic, or tested tenant isolation across API, jobs and exports | OPEN |
| Patient access and response minimization | Security and clinical lead | Case-specific approval and HTTP/portal field allowlists, cross-patient and role negatives | OPEN |
| Privileged identity controls | Security | Explicit role ceiling, audited provisioning, strong passwords, MFA, expiration, throttle, CSRF and revocation tests | OPEN |
| Data integrity and migration safety | DBA | Disposable clean install and representative upgrade, invariants, lock and recovery review | OPEN |
| Clinical scope and downtime procedure | Clinical lead | Signed registration to discharge acceptance, archive/amendment evidence, emergency and downtime drill | OPEN |
| Financial scope | Finance | Signed amount, currency, reversals, concurrent payments, receipt and Nairobi reporting checks. Approved manual or live reconciliation and fiscal process | OPEN |
| External integrations | Finance and operations | Live payment remains disabled unless verified end to end. SMTP restricted and privacy approved. Sandbox and live credentials isolated | OPEN |
| TLS and network boundaries | SRE | External scan confirms only approved edge/management endpoints, secure cookies, correct headers and private data ports | OPEN |
| Runtime identities and secrets | SRE and DBA | Runtime DB role has minimum grants, migration role separate, no shared admin credentials, approved secret injection | OPEN |
| Immutable release and security checks | CI owner | Build from lockfile, advisory triage, comprehensive secret/image checks, reviewed digests, protected environments and approved migration | OPEN |
| Browser and API verification | QA | Staged integration and E2E, unauthorized, duplicate, slow-device and recoverability regressions | OPEN |
| Performance envelope | SRE and QA | Synthetic scenario metrics, measured resource and connection envelope, documented thresholds and caps | OPEN |
| Recovery and alerts | SRE and DBA | Recent encrypted offsite backup and signed recovery evidence, isolated clean-host restore, RPO/RTO evidence, alert routing and recovery exercise | OPEN |
| Governance and human approval | Privacy lead, counsel, clinic director | Complete applicable ODPC/DHA, DPIA, retention, notices, vendors and hosting review. Signed clinical, security, finance and release authorization | OPEN |
| Synthetic staging restriction | SRE and QA | Fresh isolated database, access gateway, TLS, synthetic identity only, egress/payment blocks, no production secrets | OPEN |
| Rollback and release record | Release manager | Record backup checkpoint, digest, migration compatibility and thresholds. Rehearse rollback and document ownership | OPEN |


Review the [Phase 13 verification register](../implementation/phase-13-monitoring-backups-and-reliability/21-verification-report.md) against the intended release and infrastructure. Confirm host startup preserves deployed image identities, protected monitoring and backup storage are provisioned, and provider reconciliation and standby procedures have named owners.

## Phase 14 acceptance evidence

Use the [current verification register](../implementation/phase-14-comprehensive-verification/27-final-verification-register.md) and [staging preparation checklist](../implementation/phase-14-comprehensive-verification/25-staging-acceptance-checklist.md). Promotion requires security assessment of exact candidate digests, authenticated provenance and the existing operational gates.

Phase 14A leaves every owner gate open. Match [security dispositions](../implementation/phase-14-comprehensive-verification/29-final-container-security-disposition.md) to the final artifact digests, verify hosted results for the actual release commit, and witness [capacity and recovery](../implementation/phase-14-comprehensive-verification/32-mixed-workload-and-capacity-verification.md) with monitoring enabled. Record separate accessibility, clinical, finance and privacy acceptance. Local rehearsal cannot substitute for attestation verification or signed rollback evidence.
