# Phase 4 completion assessment

Phase 4 introduced secure account invitations, email verification, password recovery, stronger credential handling, privileged MFA, session revocation regression coverage and trusted browser-origin checks. The real email, browser and PostgreSQL scenarios passed. Phase 2 and Phase 3 regression checks passed. The dependency audit cleared six advisories and identified five remaining findings requiring upstream major compatibility review.

The original Phase 4 run remained partial because the normal application Docker build failed with storage exhaustion. Mailpit overlay and actual SMTP capture passed. Repeat API, web and migration builds and the isolated Compose runtime smoke on an environment with sufficient Docker storage. Run hosted CI on the reviewed commit. The [verification report](09-verification-report.md) records the scope of this gap.

Production acceptance also requires clinical and privacy sign-off, a deployment-proxy and TLS verification, SMTP delivery and key handling procedures, administrator recovery planning and disposition of the remaining advisories. The original handoff required successful container verification, developer review and hosted CI.

## Phase 4A technical closeout

Local verdict is `PHASE_04_LOCAL_COMPLETE`. An isolated rootless Docker daemon resolved the local storage gate. Normal API, web and migration images built, the full Compose project applied all 26 migrations, and the six containerized browser scenarios passed with actual Mailpit delivery. API and web ran as UID 1000, and all five services exited 0. The final source review replaced the unconditional 15-minute sign-out with a configurable idle timeout and an eight-hour absolute cap. All 233 authorization checks and the Phase 3 database regressions passed on rerun.

The refreshed audit reports six findings and one production-path advisory. The existing release and hosted CI gates remain. Phase 5 can follow developer review and successful hosted CI. See the [Phase 4A closeout](12-final-review-and-container-closeout.md).
