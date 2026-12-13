# Restricted synthetic staging acceptance checklist

Phase 15 starts only with infrastructure-owner and release-owner authorization. Staging uses synthetic patients, staff accounts and financial records. Use capture-only email and controlled Daraja simulation unless a separate provider acceptance exercise is explicitly approved.

## Approval and configuration

- Assign owners for releases, platform recovery, backup keys, monitoring, clinical workflows, finances and privacy. Record deployment, rollback and incident authority.
- Approve a hosting environment, supported operating system, AMD64 runtime, disk headroom, firewall rules, and sizing plan. Keep database, Redis and monitoring off the public ingress surface. Establish protected management access and documented emergency recovery access. [Sizing evidence](22-server-sizing-and-resource-recommendations.md)
- Approve a domain, DNS records, trusted TLS issuance and renewal, inbound rules and trusted proxy configuration. Verify secure cookies and same-origin web/API access.
- Confirm protected release tags and deployment environment, GHCR read access to the deployer, attestation verification permissions, and provenance access. Resolve or formally approve mandatory release-gate advisories. [Release status](05-supply-chain-and-release-verification.md)
- Provision separate database identities, synthetic admin enrollment, MFA and individual scoped staff identities. Keep environment configuration and credentials in approved custody.
- Approve offsite storage, encryption and signing keys and custodians, restore access, backup schedules and retention. Set accountable alert recipients and a procedure for testing delivery.

## Execution ordered by gates

1. Verify hosted jobs against the exact revision, regenerate scan and SBOM records from the same immutable candidate digests used in runtime verification, and record signed security disposition. Publish only through the authorized release workflow. Confirm the release manifest, source revision, migration fingerprint and attestations against the deployed digests.
2. Generate, independently read back, verify and restore an encrypted synthetic baseline. Confirm signed deployment prerequisites and appropriate database identities before deploying.
3. Deploy through the protected entry point. Verify public TLS, security headers, ingress restrictions, isolation and health. Run authorization, confidentiality and synthetic Chromium clinical, financial, portal and worker checks using final image identities.
4. Run representative concurrent reads and writes, worker recovery, monitoring and medium backup under load. Establish resource budgets, request latency, queue and connection headroom, offsite bandwidth, measured restore time and alert delivery.
5. Exercise an actual approved OS reboot and recorded-release recovery. Verify service startup ordering, revision and digest identity, intact database and Redis state, ready API, alerts and authorized recovery access.
6. Exercise approved rollback or restore under the applicable schema-compatibility policy. Verify release state, preserved volumes and migration, clinical, financial, privacy and audit invariants. Record operators, measurements, evidence and outstanding risks.

Clinical, financial, healthcare privacy, retention and organizational acceptance remain separate from synthetic staging authorization. Phase 15 requires recorded approvals before any authorization to process real patient data.

## Phase 14A handoff limits

The [local candidate](33-final-release-candidate-verification.md) has no release authorization. Require new hosted runs after the engineering changes are committed. Reconcile the [remaining package findings](29-final-container-security-disposition.md) against the exact artifacts. Retain mandatory scanner, provenance and signature checks. Complete [specialist review](30-accessibility-remediation-closeout.md) and agree on actual role counts, report cadence and network sharing before using the [capacity scenarios](32-mixed-workload-and-capacity-verification.md). Verify approved offsite custody, mixed-load restore, notification recipients, reboot, authenticated promotion and rollback separately. No Phase 15 infrastructure was provisioned.
