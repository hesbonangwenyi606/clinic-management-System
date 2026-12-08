# Independent CI/CD and security review

Two independent read-only agents reviewed the workflows/build-security path and the release/deployment/rollback path. Neither made edits. No hosted GitHub run or third-party reviewer was available.

## Findings and corrections

1. Rollback previously checked schema/worker compatibility before acquiring the deployment lock. Rollback now acquires the shared lock before reading release state or evaluating compatibility, then calls the deploy entry point with the held lock.
2. Deployment compatibility was optional. `deploy.sh` now requires an executable compatibility checker before pulling images or applying migrations.
3. A failed migration or readiness test could leave release state pointing at the previous version while newer processes were running. Deployment now records `in_progress`, `migration_failed`, `smoke_failed` or `active`; any non-active state blocks the next normal deploy pending operator resolution.
4. The manifest set `provenance.verified: true` before authenticated attestation checks. This self-assertion was removed. The manifest carries a policy marker, while `validate-release.sh` calls the GitHub attestation verifier as the trust boundary.
5. Dependency audit JSON was redirected without retention on failure. The security workflow now emits a summary and uploads a bounded report even when the audit command fails.
6. `workflow_dispatch` on the release workflow was a no-op off a SemVer tag. It was removed; publication remains protected-tag-only.
7. The browser suite injected the synthetic provider transport only into the API process, while worker polling could escape the fixture. The worker now receives the same test-only hook; the fresh rerun passed all 50 milestones.
8. The security workflow's production Compose syntax check initially omitted required synthetic environment values. Those values are now supplied, matching the validated CI Compose job.

## Remaining material findings

- The release path does not yet run the newly built web/API/migration images in production-like Compose with Nginx/HTTPS and restricted database identities before making release aliases eligible.
- The host reached 100% disk usage during image export, preventing actual image runtime, Trivy image scans and remaining integration infrastructure checks. No shared caches were pruned.
- A high dependency advisory remains in the Prisma configuration chain. The release audit fails closed; no compatible narrow upgrade or approved expiring exception is available yet.
- Deployment transport, server identity, backup readiness check, migration compatibility checker and rollback compatibility checker are external executables/configuration and have not been provisioned or run.
- `actionlint` and hosted Actions execution remain unavailable in this environment.

Do not enable release publication or deployment until these gates are addressed and rerun. The local result remains `PHASE_12_PARTIALLY_COMPLETE`.
