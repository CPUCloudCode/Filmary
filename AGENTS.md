# Taleshelf · Working conventions

- Product vision: docs/PRODUCT.md. Architecture: docs/ARCHITECTURE.md. Current feature scope and next steps: docs/ROADMAP.md. Design brief: docs/DESIGN_BRIEF.md. Releases, VPS operation, capacity, TMDB budget and mail: docs/DEPLOYMENT.md (never build on the server). Native apps (Capacitor/Tauri, sign-in handover, app builds): docs/APPS.md.
- English is the project's main language: README, docs, release notes, code comments, commit messages and pull requests. The app itself is translated into German, English, French, Spanish and Italian.
- pnpm monorepo with Turborepo. Next.js web, NestJS API, BullMQ worker and Keycloak are separate processes.
- Never commit .env files, tokens, private keys, local artifacts, database dumps or generated build/Prisma files. Only the sanitized .env.example and .env.production.example belong in Git.
- Browser access to domain data goes through /api and the shared contracts; no database or IdP admin access in the frontend. Preserve OIDC, HttpOnly sessions, CSRF, roles and private defaults.
- The app runs locally at http://localhost:4180. Respect existing data and sessions; rebuild only the affected services. Database or volume resets are never routine.
- New environment: pnpm env:init; docker compose up -d --build --wait; node --env-file=.env scripts/configure-identity.mjs. Web change: docker compose up -d --build web. Build API/worker changes selectively in the same way.
- Validate in proportion to the change: pnpm format:check, pnpm check and critical browser flows (pnpm test:e2e with the local Docker stack). README.md describes the Docker toolchain for machines without a complete local package installation.
- Metadata is real TMDB data; show missing configuration openly. Do not present planned episode, social or analytics features as implemented.
- Do not assume absolute paths from other development environments in the implementation.
