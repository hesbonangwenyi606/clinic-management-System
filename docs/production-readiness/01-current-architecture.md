# Current architecture

Baseline commit `d3f90784a94ad20da5c1183a79c880b963d1ea74`. The working tree was clean before the audit. The README, architecture illustration and three-page testing guide describe intended behavior. Source, migrations and commands supply verification.

| Path | Role and evidence |
|---|---|
| `package.json:5–16`, `package-lock.json` | npm workspaces, one lockfile, sequential API/web builds and type checks |
| `apps/web` | Next App Router, React and plain CSS. Resolved Next 15.5.29, React 19.3.1 and TypeScript 5.9.3 |
| `apps/api` | Nest 11.2.10 on Express, Prisma 6.19.3, bcryptjs 3, Nodemailer 10, PostgreSQL 16 in Compose |
| `packages/access` | Runtime CommonJS permission and visit transition definitions plus handwritten declarations. Zero dependencies in runtime, consumed by both apps |
| `Dockerfile`, `compose.yaml`, `scripts`, `.github/workflows/ci.yml` | Local container topology, initialization and backup utilities, pull request and push checks |
| `index.html:105–261` | Architecture illustration. Tailwind, Kubernetes, cloud hosting and Prometheus/Grafana shown there are outside the implemented baseline |

```mermaid
flowchart LR
 Browser --> Web[Next client workspace]
 Web --> Access[Shared access policy]
 Browser -->|Cookie JSON requests| API[NestJS API v1]
 API --> Access
 API --> PG[(PostgreSQL via Prisma)]
 API --> SMTP
 API --> Daraja[Daraja sandbox]
 Daraja -->|Callback evidence| API
```

```mermaid
sequenceDiagram
 participant B as Browser
 participant A as NestJS auth
 participant D as PostgreSQL
 B->>A: Login
 A->>D: Load account, validate password, create session
 A-->>B: HttpOnly session cookie with JWT
 B->>A: API request with cookie
 A->>D: Check session, current account and roles
 A->>A: Apply route or service permission and resource checks
 A-->>B: No-store JSON response
```

## Backend and monorepo

The API imports Auth, Patients, Visits, Operations, Workflows and M-Pesa modules with global throttle, JWT and role guards. `apps/api/src/app.setup.ts:5–24` configures the API prefix, credentialed CORS, origin filtering and strict DTO validation. `apps/api/src/health.controller.ts:5–12` separates process liveness from a PostgreSQL probe. `apps/api/src/main.ts:9–19` enables shutdown hooks. Prisma connects once per process and disconnects on shutdown. Inspection of module and workspace manifests established the application-to-policy dependency direction. A full source-level cycle scan was outside the measured checks. Controllers mostly delegate to services. Operations has a 501-line service spanning thirteen concerns, and Workflows depends on Operations for shared domain functions. The app uses Nest's normal error handling and its JSON responses vary by endpoint. The application has no generated OpenAPI contract or general response serialization boundary in bootstrap.

**ARCH-01** · Lead architect · Backend · P2 · VERIFIED_PARTIAL · 3–6 engineer-days · Depends on securing authorization and clinical invariants. `apps/api/src/operations/operations.module.ts:1–45` and `operations.service.ts:1–501` combine inventory, finance, care, employee access and reporting. Cross-domain changes have wider regression scope and selected raw Prisma payloads make field boundaries harder to review. Introduce explicit response DTOs first for sensitive reads and extract narrowly owned services inside the same Nest app. Accept when authorization and transaction regression checks pass and PR review can trace each response's allowlist to its domain owner.

**ARCH-02** · Lead architect · Workspace · P3 · VERIFIED_PARTIAL · 1–3 days · Depends on measured CI baseline. `package.json:5–16`, `packages/access/index.d.ts`, `apps/api/tsconfig.json`, `apps/web/tsconfig.json`, and `apps/web/src/lib/api.ts:19–35` show one lockfile, app-specific compiler options, typed client assertions and handwritten shared declarations. Contract drift is possible and root engine permits versions beyond CI's Node 22. Keep npm workspaces. Pin the intended runtime and npm in CI and docs, and add contract checks or generated DTO types where drift matters. Accept when a clean Node 22/npm install reproduces checks and contract changes fail CI when client expectations diverge. Split contracts/config/validation only after reuse emerges. Measure CI wall time, install size and cache hit rate before considering pnpm or Turborepo.

## Frontend

**WEB-01** · Lead architect and security workstream · P2 · VERIFIED_PARTIAL · 2–5 days · Depends on the role/payload contract. `apps/web/src/app/page.tsx:22–25,127,232–235,271–272`, `employees.tsx:1–535`, `src/lib/api.ts:19–35`, and `next.config.ts:3–12` show a static boot shell and a state-driven client workspace, dynamic imports with loading fallbacks, eager role-based prefetch and opt-in persisted email. Theme storage is local. Patient JSON uses credentialed no-store HTTP and the API replies no-store. Route-level error/loading/not-found files are absent from the tracked App Router. Split high-risk workspace state and add recovery and focus controls where browser tests show gaps. Disable remembered identity on shared terminals and test sign-out, back navigation, in-flight requests and exports. Accept with keyboard, screen-reader and responsive checks plus a cold/warm slow-network trace on clinic hardware. The browser accessibility, hydration, shared-profile leakage and runtime performance checks remain unverified. Keep native fetch unless measured duplicate requests and invalidation justify a narrowly scoped query client with logout cache eviction and no persistence.

## Deployment direction

Keep two application workspaces, shared access policy, and a modular monolith. Add `infrastructure/nginx/` and `compose.production.yml` during implementation. Keep operational docs in `docs/`. Start with one clinic per deploy and use isolated stacks/databases for independent clinics until tenant boundaries are explicitly implemented and tested. See the infrastructure and scalability audits for optional components.
