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
