# syntax=docker/dockerfile:1
FROM node:24.19.0-bookworm-slim@sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df AS node-runtime
WORKDIR /app
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

FROM node-runtime AS prisma-runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

FROM prisma-runtime AS workspace
ENV pnpm_config_store_dir=/pnpm/store PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_HOME=/opt/corepack NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/access/package.json packages/access/package.json
RUN --mount=type=cache,target=/pnpm/store,sharing=locked --mount=type=cache,target=/root/.cache/pnpm,sharing=locked test "$(pnpm --version)" = "$(node -p "require('./package.json').engines.pnpm")" && pnpm install --frozen-lockfile
COPY turbo.json .node-version .prettierrc ./
COPY apps ./apps
COPY packages ./packages

FROM workspace AS api-build
RUN pnpm exec turbo run build --filter=@cms/api
# Deploy uses a pruned frozen lockfile and can fetch its exact artifacts if
# the BuildKit content store was not restored with the workspace layers.
RUN --mount=type=cache,target=/pnpm/store,sharing=locked --mount=type=cache,target=/root/.cache/pnpm,sharing=locked pnpm --config.inject-workspace-packages=true --filter @cms/api deploy --prefer-offline --ignore-scripts --prod /runtime
# Prisma's default generator writes alongside the resolved client. Deployment
# creates a different virtual store, so transfer the generated engine and client.
RUN node -e 'const fs = require("node:fs"); const path = require("node:path"); const client = (from) => path.resolve(path.dirname(require.resolve("@prisma/client/package.json", { paths: [from] })), "../../.prisma"); fs.cpSync(client("/app/apps/api"), client("/runtime"), { recursive: true });'

FROM workspace AS migrate
RUN pnpm --filter @cms/api db:generate
USER node
CMD ["node", "apps/api/scripts/initialize.cjs"]

FROM migrate AS production-migrate-build
USER root
RUN --mount=type=cache,target=/pnpm/store,sharing=locked --mount=type=cache,target=/root/.cache/pnpm,sharing=locked pnpm --config.inject-workspace-packages=true --filter @cms/api deploy --prefer-offline --ignore-scripts --prod=false /migration-runtime
RUN node -e 'const fs = require("node:fs"); const path = require("node:path"); const client = (from) => path.resolve(path.dirname(require.resolve("@prisma/client/package.json", { paths: [from] })), "../../.prisma"); fs.cpSync(client("/app/apps/api"), client("/migration-runtime"), { recursive: true });'
# The private migration network cannot download an engine at runtime.
RUN node -e '\
  const fs = require("node:fs"); const path = require("node:path"); \
  const { createRequire } = require("node:module"); \
  const engines = (workspace) => { \
    const prisma = require.resolve("prisma/package.json", { paths: [workspace] }); \
    return path.dirname(createRequire(prisma).resolve("@prisma/engines/package.json")); \
  }; \
  const source = engines("/app/apps/api"); \
  const destination = engines("/migration-runtime"); \
  for (const prefix of ["schema-engine-", "libquery_engine-"]) { \
    const binaries = fs.readdirSync(source).filter((name) => name.startsWith(prefix)); \
    if (binaries.length !== 1) throw new Error("Expected one build-platform Prisma engine for " + prefix); \
    const binary = binaries[0]; \
    fs.copyFileSync(path.join(source, binary), path.join(destination, binary)); \
  }'
# The one-shot administrator bootstrap uses the build-platform esbuild
# binary through tsx at runtime.
RUN node -e '\
  const fs = require("node:fs"); const path = require("node:path"); \
  const platform = process.platform + "-" + process.arch; \
  const store = "/app/node_modules/.pnpm"; \
  const entry = fs.readdirSync(store).find((name) => name.startsWith("@esbuild+" + platform + "@")); \
  if (!entry) throw new Error("Missing locked esbuild platform package for " + platform); \
  const source = path.join(store, entry, "node_modules", "@esbuild", platform); \
  const destination = path.join("/migration-runtime/node_modules/@esbuild", platform); \
  if (!fs.existsSync(path.join(source, "bin", "esbuild"))) throw new Error("Missing esbuild executable for " + platform); \
  fs.mkdirSync(path.dirname(destination), { recursive: true }); \
  fs.cpSync(source, destination, { recursive: true });'

FROM prisma-runtime AS production-migrate
ARG VCS_REF=unknown
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/hesbonangwenyi606/clinic-management-System" org.opencontainers.image.revision=$VCS_REF org.opencontainers.image.version=$VERSION org.opencontainers.image.title="clinic-management-system-migration"
RUN rm -rf /usr/local/lib/node_modules/npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production
COPY --from=production-migrate-build /migration-runtime/node_modules ./node_modules
COPY package.json ./
COPY apps/api/prisma.config.ts apps/api/tsconfig.json ./
COPY apps/api/prisma/schema.prisma apps/api/prisma/production-grants.sql apps/api/prisma/bootstrap-production.ts ./prisma/
COPY apps/api/prisma/migrations ./prisma/migrations
COPY apps/api/src/auth/password-policy.ts apps/api/src/auth/common-passwords.ts ./src/auth/
COPY apps/api/scripts/migrate-production.cjs ./scripts/
RUN node -e 'require.resolve("prisma/package.json"); require.resolve("tsx");'
USER node
CMD ["node", "scripts/migrate-production.cjs"]

FROM workspace AS web-build
ARG NEXT_PUBLIC_API_URL=http://localhost:3001
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN pnpm exec turbo run build --filter=@cms/web
RUN --mount=type=cache,target=/pnpm/store,sharing=locked --mount=type=cache,target=/root/.cache/pnpm,sharing=locked pnpm --config.inject-workspace-packages=true --filter @cms/web deploy --prefer-offline --ignore-scripts --prod /runtime
# Next 15 loads TypeScript config through a runtime TypeScript dependency.
# Keep the default export in an ES module for the production-only installation.
RUN pnpm --filter @cms/web exec tsc next.config.ts --target es2022 --module es2022 --moduleResolution bundler --skipLibCheck --outDir /runtime-config \
    && mv /runtime-config/next.config.js /runtime-config/next.config.mjs \
    && rm -rf apps/web/.next/cache \
    && printf '%s\n' "$NEXT_PUBLIC_API_URL" > /runtime-config/public-api-base

FROM prisma-runtime AS api
ARG VCS_REF=unknown
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/hesbonangwenyi606/clinic-management-System" org.opencontainers.image.revision=$VCS_REF org.opencontainers.image.version=$VERSION org.opencontainers.image.title="clinic-management-system-api"
RUN rm -rf /usr/local/lib/node_modules/npm && rm -f /usr/local/bin/npm /usr/local/bin/npx
COPY --from=api-build --chown=node:node /runtime/node_modules ./node_modules
COPY --from=api-build --chown=node:node /app/apps/api/dist ./dist
ENV NODE_ENV=production
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]

FROM node-runtime AS web
ARG VCS_REF=unknown
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/hesbonangwenyi606/clinic-management-System" org.opencontainers.image.revision=$VCS_REF org.opencontainers.image.version=$VERSION org.opencontainers.image.title="clinic-management-system-web"
RUN rm -rf /usr/local/lib/node_modules/npm && rm -f /usr/local/bin/npm /usr/local/bin/npx
COPY --from=web-build --chown=node:node /runtime/node_modules ./node_modules
COPY --from=web-build --chown=node:node /app/apps/web/package.json /runtime-config/next.config.mjs ./
COPY --from=web-build --chown=node:node /runtime-config/public-api-base ./.cms-public-api-base
COPY --from=web-build --chown=node:node /app/apps/web/.next ./.next
COPY --from=web-build --chown=node:node /app/apps/web/public ./public
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
