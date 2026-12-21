FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS system
RUN apt-get update && apt-get upgrade -y --no-install-recommends && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1 SCARF_ANALYTICS=false
# Node.js 26 links libatomic, which the distroless runtime does not ship. Keep its multiarch path.
RUN mkdir -p /runtime-lib && cp -L --parents /usr/lib/*-linux-gnu/libatomic.so.1 /runtime-lib/
FROM system AS migration-runtime
# Package managers are build tools, and must not ship with the public services.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn* && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:29ee70762214fe8190cea04ef1c0a84a8365879e047ce8f911ae5a5ab2355fa2 AS runtime
COPY --from=system /usr/local/bin/node /usr/local/bin/node
COPY --from=system /runtime-lib/ /
WORKDIR /app
ENV PATH=/usr/local/bin:/usr/bin:/bin NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1 SCARF_ANALYTICS=false
FROM system AS base
RUN npm install -g pnpm@9.4.0
FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/staff/package.json ./apps/staff/package.json
COPY apps/support/package.json ./apps/support/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY packages/database/package.json ./packages/database/package.json
COPY packages/metadata/package.json ./packages/metadata/package.json
COPY packages/ui/package.json ./packages/ui/package.json
COPY packages/portal/package.json ./packages/portal/package.json
COPY packages/utils/package.json ./packages/utils/package.json
RUN --mount=type=cache,id=taleshelf-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store
FROM dependencies AS tooling
COPY . .
FROM tooling AS build
RUN pnpm db:generate && pnpm build
RUN --mount=type=cache,id=taleshelf-pnpm,target=/pnpm/store pnpm --filter @taleshelf/api deploy --prod --store-dir /pnpm/store /runtime/api && pnpm --filter @taleshelf/worker deploy --prod --store-dir /pnpm/store /runtime/worker && pnpm --filter @taleshelf/database deploy --store-dir /pnpm/store /runtime/database
RUN node scripts/prune-runtime.mjs /runtime/api /runtime/worker /runtime/database
FROM tooling AS api-build
RUN pnpm db:generate && pnpm --filter @taleshelf/api... build
RUN --mount=type=cache,id=taleshelf-pnpm,target=/pnpm/store pnpm --filter @taleshelf/api deploy --prod --store-dir /pnpm/store /runtime/api
RUN node scripts/prune-runtime.mjs /runtime/api
FROM tooling AS web-build
RUN pnpm --filter @taleshelf/web... build
FROM tooling AS portal-build
RUN pnpm --filter @taleshelf/staff... --filter @taleshelf/support... build
FROM build AS checks
CMD ["pnpm", "test"]
# Migrations only need the Prisma CLI, the schema and the migration files (~0.3 GB instead of
# the whole workspace). Database checks and fixture cleanup use the `dbtools` service instead.
FROM migration-runtime AS migrate
COPY --from=build --chown=node:node /runtime/database /app
COPY --from=build --chown=node:node /app/packages/database/prisma /app/prisma
COPY --from=build --chown=node:node /app/packages/database/prisma.config.ts /app/prisma.config.ts
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma.config.ts"]
FROM runtime AS api
ENV NODE_ENV=production
ENV RELEASES_DIRECTORY=/app/releases
COPY --from=api-build --chown=65532:65532 /runtime/api /app
COPY --from=api-build --chown=65532:65532 /app/docs/releases /app/releases
USER 65532:65532
CMD ["node", "dist/main.js"]
FROM runtime AS worker
ENV NODE_ENV=production
COPY --from=build --chown=65532:65532 /runtime/worker /app
USER 65532:65532
CMD ["node", "dist/main.js"]
FROM runtime AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=web-build --chown=65532:65532 /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=65532:65532 /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=65532:65532 /app/apps/web/public ./apps/web/public
USER 65532:65532
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
FROM runtime AS staff
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3001
COPY --from=portal-build --chown=65532:65532 /app/apps/staff/.next/standalone ./
COPY --from=portal-build --chown=65532:65532 /app/apps/staff/.next/static ./apps/staff/.next/static
USER 65532:65532
EXPOSE 3001
CMD ["node", "apps/staff/server.js"]
FROM runtime AS support
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3002
COPY --from=portal-build --chown=65532:65532 /app/apps/support/.next/standalone ./
COPY --from=portal-build --chown=65532:65532 /app/apps/support/.next/static ./apps/support/.next/static
COPY --from=portal-build --chown=65532:65532 /app/apps/support/public ./apps/support/public
USER 65532:65532
EXPOSE 3002
CMD ["node", "apps/support/server.js"]
FROM runtime AS support-api
ENV NODE_ENV=production RELEASES_DIRECTORY=/app/releases
COPY --from=api-build --chown=65532:65532 /runtime/api /app
COPY --from=api-build --chown=65532:65532 /app/docs/releases /app/releases
USER 65532:65532
EXPOSE 4001
CMD ["node", "dist/support-main.js"]
FROM postgres:18.7-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71 AS database
# Apply available distro fixes; running as postgres needs no root-to-user helper.
RUN apk upgrade --no-cache && rm -f /usr/local/bin/gosu
USER postgres
FROM checks AS test
RUN pnpm exec playwright install --with-deps chromium
CMD ["pnpm", "test:e2e"]
