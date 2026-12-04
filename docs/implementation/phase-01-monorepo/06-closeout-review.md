# Phase 1A closeout review

## Executive summary

Phase 1 remains partially complete. The clinician discrepancy is a **read authorization assertion**. The shared policy, server implementation, existing unit tests, and upstream README support TRIAGE read access for all three clinician roles. The live verification script excludes TRIAGE from its expectation. Recommend retaining clinician read access and correcting the stale script only after the owner approves the matrix. Clinician TRIAGE and RECOVERY writes and amendments remain denied for the standalone roles. SEC-01 remains a separate unresolved finding about clinical payloads returned to reception.

## Exact failure and historical evidence

[`apps/api/scripts/verify-access.cjs:119`](../../../apps/api/scripts/verify-access.cjs#L119) asserts:

```js
assert.ok(
  notes.every((note) => ['CLINICAL', 'RECOVERY'].includes(note.department)),
);
```

The script creates TRIAGE, CLINICAL, RECOVERY and CATERING fixtures, then asks for the unfiltered `GET /operations/care` under each clinician identity. The endpoint checks `care.read` and filters by `careDepartmentsFor`, which returns TRIAGE, CLINICAL and RECOVERY for each of the three roles. The first returned TRIAGE note fails the predicate. The assertion is present in the original HEAD version. Git history shows the assertion in `06c4f1d` and clinician TRIAGE in `785bd8e`. The explicit expected department filter in `operations.test.cjs:156–159` independently includes TRIAGE. The production-era audit recorded 60 service tests but did not do a live disposable access run. The Phase 1 isolated run reproduced this assertion after correcting a synthetic password fixture. The role definitions, assertion and tests were preserved in closeout.

## Current and recommended clinician matrix

Triplets are ordered **`CLINICIAN_1` / `CLINICIAN_2` / `CLINICIAN_3`**, all considered as standalone roles. A user with additional roles receives their combined grants. Menu customization can narrow presentation. It does not grant server rights in the reviewed code, despite the description in the incoming README commit. The proposed column is clinical and privacy judgment for owner review.

| Capability                 | Current shared policy (1/2/3)                            | Backend enforcement                                                                                                              | Frontend visibility                                                     | Existing test expectation and discrepancy                                                                                       | Recommended (all three)                                                                                        |
| -------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| View patient demographics  | Yes/Yes/Yes, `patients.read`                             | Patient list and detail require the permission. Detail currently returns the patient model with visit summaries [P]              | Desk search and View record [U]                                         | Access script verifies a reception read and clinician write denial. No standalone clinician demographic projection check [V]    | Allow care-relevant demographics. Approve field and relationship scope explicitly                              |
| View patient history       | Yes/Yes/Yes, `patients.read`, `visits.history`           | Patient detail contains visit summaries, visit history returns workflow events, and chart applies separate projections [P][H][W] | Patient detail and visit/workflow views [U]                             | Reception history is tested. No complete clinician history projection assertion [V]                                             | Allow relevant visit and longitudinal history. Define scope and audit sensitive reads                          |
| View triage assessments    | Yes/Yes/Yes, `care.read` and TRIAGE in department filter | Care list and visit chart include TRIAGE [O][W]                                                                                  | Triage menu, records and vitals. No create form [U][F]                  | Unit tests affirm access. Live script at line 119 excludes TRIAGE [T][V]                                                        | Allow read-only triage for care continuity within approved encounter scope                                     |
| Create triage assessments  | No/No/No, `care.triage` required                         | Care POST checks department-specific grant and open visit [O]                                                                    | Create form hidden [F]                                                  | TRIAGE validation tested under privileged fixture. No direct three-role negative create case found [T]                          | Deny for standalone clinician roles. Use separately granted triage role                                        |
| Update triage assessments  | No/No/No                                                 | No in-place update route. Amendments also require `care.triage` and original author or administrator [W]                         | Amendment form hidden [F]                                               | Shared policy parity covers mappings. No specific clinician TRIAGE amendment denial case found [S][V]                           | Deny in-place updates. Restrict append-only correction to authorized author or approved supervisor             |
| View clinical records      | Yes/Yes/Yes, `care.read` + CLINICAL                      | Care list and chart apply department filter [O][W]                                                                               | Clinical records and care detail [U][F]                                 | Live script includes CLINICAL in allowed set and expects care list 200 [V]                                                      | Allow within approved care scope                                                                               |
| Create clinical notes      | Yes/Yes/Yes, `care.clinical`                             | Care POST requires the grant and an open visit [O]                                                                               | Clinical creation form [F]                                              | Unit tests affirm grant. Live script expects 201 but reaches the failed read assertion first [T][V]                             | Allow append-only notes on eligible visits. Retain author attribution                                          |
| Request laboratory tests   | Yes/Yes/Yes, `labs.create`                               | Grant and open-visit check [O]                                                                                                   | Lab request form [F]                                                    | All three positive policy checks [T]                                                                                            | Allow ordering for eligible encounters                                                                         |
| View laboratory results    | Yes/Yes/Yes, `labs.read`                                 | Lab list and chart permit reading. Finalization/amendment require `labs.result`, which clinicians lack [O][W]                    | Labs list and result details. No finalization form [F]                  | Tests affirm lab-list access and deny `labs.result`; live script expects 200 [T][V]                                             | Allow results for approved care scope. Reserve finalization for qualified roles                                |
| Prescribe medication       | Yes/Yes/Yes, `prescriptions.create`                      | Stock and open-visit checks follow role check [O]                                                                                | Prescriptions embedded in Clinical records [F]                          | All three positive policy checks. Integration exercises transaction with privileged fixture [T]                                 | Allow for credentialed prescribers. Approve any tier distinctions separately                                   |
| Dispense medication        | No/No/No, `prescriptions.dispense`                       | Server requires pharmacy/admin grant and validates dispensing transaction [O]                                                    | Dispense control hidden [F]                                             | Pharmacist transaction and combined-role permission tested. No all-three clinician denial assertion found [T]                   | Deny for standalone clinicians. Retain pharmacy separation                                                     |
| View pharmacy stock        | Yes/Yes/Yes, `stock.read`                                | Read path allows stock. Adjustments and receipts require separate grants [O]                                                     | Stock inventory and prescription picker, without adjustment form [U][F] | Unit and verification script expect read and restrict writes [T][V]                                                             | Allow prescribing-relevant stock availability. Keep inventory mutation separate                                |
| View recovery records      | Yes/Yes/Yes, `care.read` + RECOVERY                      | Care list and chart include recovery [O][W]                                                                                      | Nursing Kardex read view [U][F]                                         | Both unit test and live assertion include RECOVERY [T][V]                                                                       | Allow relevant read-only recovery observations                                                                 |
| Create recovery records    | No/No/No, `care.recovery` required                       | Recovery care POST checks grant [O]                                                                                              | Recovery create form hidden [F]                                         | All three negative policy checks. Live script expects 403 after failed read assertion [T][V]                                    | Reserve for qualified recovery role                                                                            |
| Update recovery records    | No/No/No                                                 | No in-place route. Addendum requires `care.recovery` and original author or administrator [W]                                    | Amendment form hidden [F]                                               | Negative shared write checks. No direct three-role amendment case found [T]                                                     | Deny in-place updates. Reserve auditable correction for appropriately authorized staff                         |
| Change visit status        | Yes/Yes/Yes, `visits.status` and configured transitions  | Status endpoint checks state and role. Admission and discharge have dedicated workflows and guards [H][W]                        | Workflow control and allowed transitions, plus Inpatient workflow [U]   | Transition parity and inpatient lifecycle tests exist. The access script specifically denies receptionist transitions [S][T][V] | Allow approved transitions only. Review occupied-bed lifecycle independently under CL-01                       |
| Access billing information | No/No/No, `invoices.read` and billing actions denied     | Invoice list rejects. Patient detail omits paid amounts when permission is absent [O][P]                                         | Billing menu and paid column hidden [U]                                 | All three invoice-list denials are unit tested and expected by live script [T][V]                                               | Keep financial data and mutations separate. Any care-facing payment indicator requires explicit field approval |

### File and line key

- **S** Role lists, default modules, action map and care/status helpers in [packages/access/index.js](../../../packages/access/index.js#L5), lines 45–116 and 173–243. [Generated declarations](../../../packages/access/index.d.ts#L1) expose roles and helper signatures at lines 1–4, 30 and 46–52. Declarations define types. Runtime values determine permissions. [Parity tests](../../../packages/access/access.test.cjs) preserve keys and behavior.
- **P** [Patients controller](../../../apps/api/src/patients/patients.controller.ts#L16), lines 16–42, and [Patients service](../../../apps/api/src/patients/patients.service.ts#L104), lines 104–139.
- **H** [Visits controller](../../../apps/api/src/visits/visits.controller.ts#L32), lines 32–46, and [Visits service](../../../apps/api/src/visits/visits.service.ts#L68), lines 68–71 and 139–163.
- **W** [Workflow controller](../../../apps/api/src/workflows/workflows.module.ts#L11), lines 11–26, and [Workflow service](../../../apps/api/src/workflows/workflows.service.ts#L77), lines 77–89 and 101–106. Chart authorization is broader than the department-list gate and projects patient clinical fields. This is relevant to the separate SEC-01 review.
- **O** [Operations controller](../../../apps/api/src/operations/operations.module.ts#L14), lines 14–31, and [Operations service](../../../apps/api/src/operations/operations.service.ts#L16), lines 16–25, 43–112 and 134–163.
- **U** [Workspace and desk](../../../apps/web/src/app/page.tsx#L478), lines 478–506, 523–548, 586–589 and 657–684. [Patient record](../../../apps/web/src/app/patient-record.tsx#L83), lines 83–92, and [visit controls in the workspace](../../../apps/web/src/app/page.tsx#L675).
- **F** [Department UI](../../../apps/web/src/app/operations.tsx#L19), lines 19–39, 84–92 and 95–108.
- **T** [Operations tests](../../../apps/api/test/operations.test.cjs#L145), lines 38–59, 145–159, 174–196 and 232–250. [Security workflow tests](../../../apps/api/test/security-workflows.test.cjs#L20), lines 20–46. [Workflow integration](../../../apps/api/test/workflow.integration.cjs#L20), lines 20–29.
- **V** [Access verifier](../../../apps/api/scripts/verify-access.cjs#L89), lines 89–124. Expectations after line 119 were not exercised by the failing Phase 1 run.
- [JWT auth guard](../../../apps/api/src/auth/jwt-auth.guard.ts#L40), lines 40–60, reloads user role and session version. [Roles guard](../../../apps/api/src/auth/roles.guard.ts#L13), lines 13–27, denies routes without a policy and checks assigned roles. Service-authorized routes apply policy in their service. [Role aggregation](../../../apps/api/src/auth/auth.types.ts#L14) combines primary and additional roles. The menu limits are exercised independently in Operations tests.

## Owner decisions and synchronization

1. Approve TRIAGE read access for the three clinician roles while preserving triage/recovery write denial. Confirm whether encounter assignment, clinic-wide access, emergency access and minimum field projections should differ. The implementation currently has no clinician-assignment predicate on the reviewed list and chart reads.
2. Confirm whether clinician tiers have distinct credential, prescribing, history, or workflow responsibilities. Source parity verifies identical defaults. The proposed matrix assumes no new distinction without clinical approval.
3. Approve a later script-only reconciliation if the read matrix is accepted. The correction should require expected fixture departments, forbid CATERING, and independently verify TRIAGE and RECOVERY write/amendment denials. If the owner instead elects to remove TRIAGE reads, that calls for a coordinated policy, API/UI expectation, and documentation change under authorization review. No changes were applied here.

`git fetch origin` refreshed remote references without integrating them. Local `main` is at `d3f9078`, zero ahead and one behind `origin/main` at `d909a8f` (Update clinic workspace README). The incoming diff is README-only, 11 insertions and 10 deletions. The worktree remains dirty with Phase 1 and pre-existing untracked audit/IDE paths. README overlap is likely, especially the role table, menu semantics and API documentation. No code overlap appears in the incoming commit. The upstream claim that customized menus can grant read access conflicts with the current server role check and menu tests. Keep that statement out of reconciled docs unless a separate verified policy supports it.

After review and authorization, preserve the worktree with an independently verified backup or approved WIP commit on a separate branch. Use a clean branch/worktree at refreshed origin/main to integrate selected changes. Reconcile README manually against verified current behavior and rerun gates before proposing integration. No branch move, merge, pull, rebase, reset, staging, commit or push was performed.

## Monorepo configuration assessment

- Three private workspaces, one pnpm lockfile, Node 22.23.5, pnpm 10.34.9 and Turbo 2.11.13. Both apps use `workspace:*` for access. The web manifest has no Nest or Prisma dependency. No unrelated shared package, worker or database workspace exists.
- `turbo.json:9–77` hashes access transitively and public Next build inputs, uses local-only cache, and excludes Next build/dev caches. API build and typecheck depend on uncached Prisma generation. Compiled tests depend on API build and generation. Direct `pnpm --filter @cms/api build` or `typecheck` bypasses that task graph and needs prior generation in a clean checkout. Use filtered Turbo or explicitly generate first.
- `Dockerfile:11–39` installs from the frozen lock, deploys filtered production dependencies and transfers generated Prisma artifacts into the matching API virtual store. `Dockerfile:39–58` uses non-root runtime stages and compiled Next config. Existing evidence confirms earlier image/runtime checks. `compose.yaml:1–63` preserves localhost bindings, initialization, readiness and the named database volume.
- `.github/workflows/ci.yml:22–40` is validation-only. It runs the quality gate and PostgreSQL integration on an explicitly marked `_test` DB, but lacks a running-stack `verify:access` gate. Hosted CI is still unverified. Add the access gate only after approved expectations are reconciled and keep the suite synthetic.
- The web lint ceiling is a count (`apps/web/package.json:9`). A new warning could replace an old one without failing. Formatting is fingerprinted per file. This is tracked debt, with no tooling refactor in this closeout.

## Additional verification and residual risk

- Prior hosted CI and native Windows results remain unverified. Windows command documentation is present. Phase 1 verified the migration on Linux. The old 11 advisory IDs remain tracked as DEP-01. Closeout performed no new registry vulnerability scan or upgrade.
- Eight legacy web ESLint warnings are recorded, three Next image notices in Account and five Hooks notices in Inpatient, Operations, Patient Flow Report, Reports and Record Picker. The prior Prettier gate recorded 70 fingerprinted legacy files. Treat those baselines as quality debt rather than authorization evidence.
- The synthetic browser results are recorded below. Browser traffic was restricted to the two local app ports. No SMTP or payment credentials were passed to containers. No provider transaction was attempted. The test used the Phase 1 images and a separate database ending in `_test`. It left the developer database untouched.
- SEC-01 remains open. A denied department-list request is insufficient evidence about chart or other patient payloads. CL-01, DEP-01 and wider release verification remain open.

## Browser smoke evidence

Chromium 158.0.8127.107 with Playwright Core 1.65.2 exercised the local production images against disposable PostgreSQL 16 Alpine. All 24 migrations applied. The runner removed its named test containers, database volume, and network. Two initial automation attempts needed a required patient-action selection, a disambiguated patient picker, and expansion of the correct sidebar group. The final run passed the checks below.

| Scenario                                                 | Result            | Observed boundary                                                                                                                                               |
| -------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login as receptionist and `CLINICIAN_1`                  | PASS              | UI sign-in and authenticated session                                                                                                                            |
| Role-specific navigation                                 | PASS              | Reception lacked the clinical menu. Clinician opened Triage and had no creation form                                                                            |
| Registration form and separate registration action       | PASS within scope | UI opened the consultation payment dialog. The separate authenticated patient endpoint returned 201 from the browser. Provider-dependent completion was NOT_RUN |
| Patient search and visit creation                        | PASS              | UI patient picker and directory search. Visit POST returned 201                                                                                                 |
| Authorized clinical access                               | PASS              | Standalone clinician browser session received 200 for the clinical department list and visit chart                                                              |
| Unauthorized clinical department list                    | PASS              | Reception browser session received 403. This result does not exercise reception chart projections                                                               |
| Logout                                                   | PASS              | Both browser sessions returned to sign-in and `/auth/me` returned 401                                                                                           |
| Other clinician sessions and wider interactive workflows | NOT_RUN           | Single-role parity and server tests provide separate evidence for the other roles                                                                               |

The four access parity checks, the generated declaration drift check and `git diff --check` also passed during closeout. The full `pnpm verify:access` was not rerun in closeout. Its latest recorded execution remains the Phase 1 failure.

## Proposed commits and next actions

Suggested groups are workspace/runtime and lockfile, shared access declarations and parity, lint and formatting, Docker/CI and operational compatibility, and documentation. Keep this review as its own documentation change or include it in the Phase 1 documentation group. Keep any later role or assertion change separately reviewable after owner approval.

Approve the clinician matrix, reconcile the verification script against it, rerun the isolated access check and obtain hosted CI evidence after an authorized integration. Phase 1 completion remains open. Phase 2 has not started.

## Appendix — actual working-tree configuration

The ten requested files are copied below. The CI password and database URL shown are checked-in disposable test fixtures. Local dotenv files and runtime credentials are omitted.

### `package.json`

```text
{
  "name": "clinic-management-system",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "turbo run dev",
    "build": "turbo run build",
    "lint": "turbo run lint",
    "typecheck": "turbo run typecheck",
    "test": "turbo run test:compiled @cms/access#test",
    "format": "prettier --write .",
    "format:check": "node scripts/check-format.cjs",
    "check": "pnpm format:check && turbo run lint typecheck build test:compiled @cms/access#test",
    "db:generate": "pnpm --filter @cms/api run db:generate",
    "db:validate": "pnpm --filter @cms/api run db:validate",
    "db:migrate": "pnpm --filter @cms/api run db:migrate",
    "db:deploy": "pnpm --filter @cms/api run db:deploy",
    "db:seed": "pnpm --filter @cms/api run db:seed",
    "test:integration": "pnpm --filter @cms/api run test:integration",
    "test:integration:full": "pnpm --filter @cms/api run test:integration:full",
    "verify:access": "pnpm --filter @cms/api run verify:access"
  },
  "devDependencies": {
    "prettier": "3.8.3",
    "turbo": "2.11.13"
  },
  "engines": {
    "node": "22.23.5",
    "pnpm": "10.34.9"
  },
  "packageManager": "pnpm@10.34.9"
}
```

### `pnpm-workspace.yaml`

```text
packages:
  - 'apps/*'
  - 'packages/*'

engineStrict: true
onlyBuiltDependencies:
  - '@prisma/engines'
  - esbuild
```

### `turbo.json`

```text
{
  "$schema": "https://turbo.build/schema.json",
  "remoteCache": {
    "enabled": false
  },
  "globalDependencies": [".node-version", ".prettierrc"],
  "tasks": {
    "transit": {
      "dependsOn": ["^transit"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "build": {
      "dependsOn": ["transit"]
    },
    "@cms/web#build": {
      "dependsOn": ["transit"],
      "outputs": [".next/**", "!.next/cache/**", "!.next/dev/**"],
      "inputs": [
        "$TURBO_DEFAULT$",
        ".env",
        ".env.local",
        ".env.production",
        ".env.production.local"
      ],
      "env": ["NEXT_PUBLIC_API_URL"],
      "passThroughEnv": ["NEXT_TELEMETRY_DISABLED"]
    },
    "@cms/api#build": {
      "dependsOn": ["transit", "db:generate"],
      "outputs": ["dist/**"]
    },
    "db:generate": {
      "cache": false
    },
    "@cms/api#dev": {
      "cache": false,
      "persistent": true,
      "passThroughEnv": [
        "DATABASE_URL",
        "JWT_SECRET",
        "CMS_*",
        "SMTP_*",
        "MPESA_*"
      ]
    },
    "@cms/web#dev": {
      "cache": false,
      "persistent": true,
      "passThroughEnv": ["NEXT_PUBLIC_API_URL", "NEXT_TELEMETRY_DISABLED"]
    },
    "lint": {
      "dependsOn": ["transit"],
      "cache": false
    },
    "typecheck": {
      "dependsOn": ["transit"],
      "cache": false
    },
    "@cms/api#typecheck": {
      "dependsOn": ["transit", "db:generate"],
      "cache": false
    },
    "@cms/web#typecheck": {
      "dependsOn": ["transit", "build"],
      "cache": false
    },
    "test": {
      "dependsOn": ["transit"]
    },
    "@cms/api#test:compiled": {
      "dependsOn": ["build", "db:generate"]
    }
  }
}
```

### `.node-version`

```text
22.23.5
```

### `apps/web/package.json`

```text
{
  "name": "@cms/web",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint . --max-warnings 8",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@cms/access": "workspace:*",
    "jspdf": "^4.2.1",
    "next": "^15.2.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  },
  "devDependencies": {
    "@next/eslint-plugin-next": "15.5.29",
    "@types/node": "^22.10.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "eslint": "9.39.4",
    "eslint-plugin-react": "7.37.5",
    "eslint-plugin-react-hooks": "5.2.0",
    "typescript": "^5.7.2",
    "typescript-eslint": "8.63.0"
  }
}
```

### `apps/api/package.json`

```text
{
  "name": "@cms/api",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "pnpm run db:generate && nest start --watch",
    "build": "nest build",
    "start": "node dist/main.js",
    "lint": "eslint . --max-warnings 0",
    "typecheck": "tsc --noEmit --incremental false",
    "db:generate": "prisma generate --config prisma.schema.config.ts",
    "db:validate": "prisma validate --config prisma.schema.config.ts",
    "db:migrate": "prisma migrate dev",
    "db:deploy": "prisma migrate deploy",
    "db:seed": "tsx prisma/seed.ts",
    "test": "pnpm run db:generate && pnpm run build && pnpm run test:compiled",
    "test:compiled": "node --test --experimental-test-isolation=none --test-reporter=spec test/*.test.cjs",
    "test:integration": "pnpm run db:generate && pnpm run build && node --test test/*.integration.cjs",
    "test:integration:full": "pnpm run test:integration",
    "verify:access": "node scripts/verify-access.cjs"
  },
  "dependencies": {
    "@cms/access": "workspace:*",
    "@nestjs/common": "^11.0.0",
    "@nestjs/core": "^11.0.0",
    "@nestjs/jwt": "^11.0.0",
    "@nestjs/platform-express": "^11.0.0",
    "@nestjs/throttler": "^6.4.0",
    "@prisma/client": "^6.0.0",
    "bcryptjs": "^3.0.2",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.14.1",
    "cookie-parser": "^1.4.7",
    "dotenv": "^16.4.7",
    "nodemailer": "^10.6.1",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.1"
  },
  "devDependencies": {
    "@nestjs/cli": "^11.0.0",
    "@types/cookie-parser": "^1.4.8",
    "@types/express": "^5.0.0",
    "@types/node": "^22.10.0",
    "@types/nodemailer": "^8.0.2",
    "eslint": "9.39.4",
    "prisma": "^6.0.0",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2",
    "typescript-eslint": "8.63.0"
  }
}
```

### `packages/access/package.json`

```text
{
  "name": "@cms/access",
  "version": "0.1.0",
  "private": true,
  "main": "index.js",
  "types": "index.d.ts",
  "scripts": {
    "types:generate": "tsc --project tsconfig.json",
    "typecheck": "node --test declarations.test.cjs",
    "test": "node --test access.test.cjs"
  },
  "devDependencies": {
    "typescript": "5.9.3"
  }
}
```

### `Dockerfile`

```text
# syntax=docker/dockerfile:1
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS node-runtime
WORKDIR /app

FROM node-runtime AS prisma-runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

FROM prisma-runtime AS workspace
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_HOME=/opt/corepack NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/access/package.json packages/access/package.json
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY turbo.json .node-version .prettierrc ./
COPY apps ./apps
COPY packages ./packages

FROM workspace AS api-build
RUN pnpm exec turbo run build --filter=@cms/api
RUN --mount=type=cache,target=/pnpm/store pnpm --filter @cms/api deploy --legacy --offline --ignore-scripts --prod --store-dir=/pnpm/store /runtime
# Prisma's default generator writes alongside the resolved client. Deployment
# creates a different virtual store, so transfer the generated engine and client.
RUN node -e 'const fs = require("node:fs"); const path = require("node:path"); const client = (from) => path.resolve(path.dirname(require.resolve("@prisma/client/package.json", { paths: [from] })), "../../.prisma"); fs.cpSync(client("/app/apps/api"), client("/runtime"), { recursive: true });'

FROM workspace AS migrate
RUN pnpm --filter @cms/api db:generate
USER node
CMD ["node", "apps/api/scripts/initialize.cjs"]

FROM workspace AS web-build
ARG NEXT_PUBLIC_API_URL=http://localhost:3001
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN pnpm exec turbo run build --filter=@cms/web
RUN --mount=type=cache,target=/pnpm/store pnpm --filter @cms/web deploy --legacy --offline --ignore-scripts --prod --store-dir=/pnpm/store /runtime
# Next 15 loads TypeScript config through a runtime TypeScript dependency.
# Compile the config for the production-only installation.
RUN pnpm --filter @cms/web exec tsc next.config.ts --target es2022 --module commonjs --skipLibCheck --outDir /runtime-config \
    && rm -rf apps/web/.next/cache

FROM prisma-runtime AS api
COPY --from=api-build --chown=node:node /runtime/node_modules ./node_modules
COPY --from=api-build --chown=node:node /app/apps/api/dist ./dist
ENV NODE_ENV=production
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]

FROM node-runtime AS web
COPY --from=web-build --chown=node:node /runtime/node_modules ./node_modules
COPY --from=web-build --chown=node:node /app/apps/web/package.json /runtime-config/next.config.js ./
COPY --from=web-build --chown=node:node /app/apps/web/.next ./.next
COPY --from=web-build --chown=node:node /app/apps/web/public ./public
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
```

### `compose.yaml`

```text
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: cms
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set a strong URL-safe POSTGRES_PASSWORD in .env}
      POSTGRES_DB: clinic_management
    ports:
      - '127.0.0.1:${POSTGRES_PORT:-5432}:5432'
    volumes:
      - cms_database:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U cms -d clinic_management']
      interval: 5s
      timeout: 5s
      retries: 10
  migrate:
    build:
      context: .
      target: migrate
    env_file: .env
    environment:
      DATABASE_URL: postgresql://cms:${POSTGRES_PASSWORD}@db:5432/clinic_management?schema=public
    command: ['node', 'apps/api/scripts/initialize.cjs']
    depends_on:
      db:
        condition: service_healthy
  api:
    build:
      context: .
      target: api
    env_file: .env
    environment:
      DATABASE_URL: postgresql://cms:${POSTGRES_PASSWORD}@db:5432/clinic_management?schema=public
      CMS_API_PORT: '3001'
    ports:
      - '127.0.0.1:3001:3001'
    healthcheck:
      test:
        [
          'CMD',
          'node',
          '-e',
          'fetch("http://127.0.0.1:3001/api/v1/health/ready").then(r => process.exit(r.ok ? 0 : 1))',
        ]
      interval: 5s
      timeout: 5s
      retries: 10
    depends_on:
      migrate:
        condition: service_completed_successfully
  web:
    build:
      context: .
      target: web
      args:
        NEXT_PUBLIC_API_URL: ${NEXT_PUBLIC_API_URL:-http://localhost:3001}
    ports:
      - '127.0.0.1:3000:3000'
    depends_on:
      - api
volumes:
  cms_database:
```

### `.github/workflows/ci.yml`

```text
name: Validate CMS
on: [push, pull_request]

permissions:
  contents: read

jobs:
  validate:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: cms
          POSTGRES_PASSWORD: ci-password
          POSTGRES_DB: cms_test
        ports: ['5432:5432']
        options: >-
          --health-cmd "pg_isready -U cms -d cms_test"
          --health-interval 5s --health-timeout 5s --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .node-version
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm check
        env:
          NEXT_TELEMETRY_DISABLED: '1'
          TURBO_TELEMETRY_DISABLED: '1'
      - run: pnpm db:validate
      - name: Run PostgreSQL integration tests
        run: |
          pnpm db:deploy
          pnpm test:integration:full
        env:
          DATABASE_URL: postgresql://cms:ci-password@localhost:5432/cms_test?schema=public
          CMS_TEST_DATABASE: 'true'
```
