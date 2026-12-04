# Architecture decisions

Migrate the existing npm workspaces in place. pnpm's isolated linking and workspace protocol make declared dependencies and internal resolution explicit. Turbo schedules independent work concurrently, propagates dependency changes into task hashes and restores local build artifacts. The old sequential npm scripts required less tooling but lacked a task graph, and a new starter would introduce unrelated application and layout changes.

Phase 1 originally pinned Node.js 22.23.5. Phase 1C pins Node.js 24.19.0 in `.node-version` and the Docker base image. Both CI jobs read the version file. The private root enforces `>=24.19.0 <25` for workspace installs. See the [runtime closeout](08-runtime-compatibility-and-git-closeout.md) for compatibility evidence. pnpm 10.34.9 supports frozen installs, reviewed dependency scripts and filtered runtime deployment. Turbo 2.11.13 is pinned at the root. This adds tooling and cache disk usage in exchange for reproducibility and isolated app build targets. Remote cache remains disabled.

```mermaid
flowchart LR
  B[Browser] --> W[apps/web · Next.js]
  B -->|Credentialed HTTP API| A[apps/api · NestJS]
  W --> S[packages/access]
  A --> S
  A -->|Prisma| P[(PostgreSQL 16)]
```

Both application manifests depend on `@cms/access`. The package has no runtime dependencies and contains roles, permissions, menus and visit transitions. The API enforces authorization. The web uses the same definitions for display and navigation. The package is authored in CommonJS and tracks TypeScript declarations generated from JSDoc for tooling and bundler consumers.

The only UI lives inside the Next application. Prisma, migrations, seeds, DTO validation and domain code stay in Nest. Later Redis and BullMQ producers, processors and optional separate worker entry point belong to the same backend workspace. The backend can run API and worker processes separately when justified.

TypeScript and ESLint remain local to the apps to handle bundler/JSX and CommonJS/decorators independently. Prettier has one repository configuration. Next remains strict. The API preserves its existing partial strictness settings, including explicit null and implicit-any checks. A shared package requires demonstrated reuse, identified consumers, ownership, measurable benefit and approval. A lightweight shared config or generated OpenAPI client can be evaluated when the contract phase establishes an authoritative API schema. Today, handwritten web types and API DTOs can drift independently, particularly where web fetch assertions accept a changed payload without validating its shape.

```mermaid
flowchart BT
  Access[packages/access source] --> Transit[Dependency hash]
  Transit --> Web[Next build and checks]
  Transit --> Api[Nest build and checks]
  Gen[Uncached Prisma generation] --> Api
  Api --> Test[Compiled API service tests]
```
