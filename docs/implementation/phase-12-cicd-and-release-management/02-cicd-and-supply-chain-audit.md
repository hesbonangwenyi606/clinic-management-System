# CI/CD and supply-chain audit

The starting `.github/workflows/ci.yml` had two jobs: a workspace/integration job and live access verification. It used mutable action tags (`checkout@v4`, `pnpm/action-setup@v4`, `setup-node@v4`), broad push/PR triggers, default checkout credentials, PostgreSQL `16` and one integration database. It did not run the standard integration command separately, distributed limiter checks, browser regression, production Compose resolution, image build/security scan, SBOM or release provenance. There was no registry, release, deployment or rollback workflow and no Dependabot configuration.

Confirmed hardening gaps: action refs were not immutable; CI did not establish the declared Postgres minor; distributed Redis behavior was not a gate; no release artifact identity/promotion existed; and the 50 milestone browser verifier was not automated in hosted CI. Existing safeguards: Node/pnpm pinning, frozen lockfile, Turbo checks, migration scripts and separate API/worker/migration database roles in production Compose. External requirements: branch protection, protected release tags, GitHub environment approvals and package visibility. Phase 13: production backups/monitoring/alerting.

Production Docker targets are `web`, `api`, and `production-migrate`; worker reuses API. Production Compose consumes image variables and the web build already uses same-origin `/`. No actual release was published.

## Source evidence

- Starting workflow `.github/workflows/ci.yml` lines 2, 27–29 used `push`/`pull_request` and mutable action tags; lines 17–25 used unpinned PostgreSQL `16` and one `cms_test` database; lines 40–54 ran only `test:integration:full`. These source lines support the action pinning, PostgreSQL minor pinning and standard/full suite changes.
- Starting `.github/workflows/ci.yml` lines 56–80 show a separate access job but no Redis distributed-limiter job or browser job. The current workflow adds those jobs and a browser milestone assertion.
- `Dockerfile` lines 2 and 8–18 pin the Node base image and install the locked workspace; lines 66–83 define the migration runtime; lines 96–119 define API and web production runtimes and non-root users. `compose.prod.yaml` lines 78–80 use the web digest, lines 110–112 use the API digest, and lines 151–154 reuse that same API image for the worker.
- The web build contract is `Dockerfile` lines 85–94 and `compose.prod.yaml` lines 88–92. `infrastructure/deployment/build-release-images.sh` builds targets `web`, `api`, `production-migrate` for `linux/amd64`; it tags by full source SHA and requests SBOM and provenance metadata.
- Actual remote identity came from `git remote -v`: `hesbonangwenyi606/clinic-management-System`; the GHCR workflow paths lowercase the owner/repository. GitHub API/DNS access prevented hosted run and upstream action SHA confirmation.
- Current dependency evidence is the executed `pnpm audit --prod --audit-level high`: high `GHSA-ggr8-5vv4-36mx`, `deepmerge-ts@7.1.5`, path `apps/api > @prisma/client > prisma > @prisma/config`. The release gate currently fails on that unapproved finding.

The OPS-04 workflow hardening and OPS-06 image checks are implemented as configuration but lack hosted/runtime proof. OPS-01, OPS-03 and production Compose safeguards are inherited from Phase 11. DEP-01 remains a confirmed unresolved release gate. GitHub branch/environment/package controls are external owner configuration; full-history secret scanning remains unimplemented.
