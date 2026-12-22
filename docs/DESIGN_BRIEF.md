# Taleshelf · Handover to the design agent

> Historical brief from November 2026. It describes the state at that time; the current scope is in [ROADMAP.md](ROADMAP.md).

## Assignment

Turn the existing Taleshelf app into a distinctive, high-quality and consistent product. Implement the new design in the existing monorepo. The working application with real data, sign-in and a stored library is the foundation.

Taleshelf is a personal and prospectively social platform for discovering, collecting, rating and tracking movies and TV shows. Guiding idea: **Your Stories. Your Universe.** AniList inspires information architecture, tracking, library and later profiles/statistics; Letterboxd inspires diary, reviews and film culture; TMDB provides metadata. Streaming playback is not part of the product.

## Current state

The local system runs entirely in Docker. The architecture follows Kurslink and LedgerFlow, in particular the separation of application and identity.

- Frontend: Next.js App Router, React, strict TypeScript, Tailwind CSS, shared UI primitives in the style of Radix/shadcn, Lucide, TanStack Query, React Hook Form/Zod, Motion.
- Backend: modular NestJS REST API with OpenAPI, Prisma 7 and PostgreSQL.
- Background processing: BullMQ worker and Redis; metadata cache and server-side sessions.
- Identity: separate Keycloak with its own database, OIDC Authorization Code + PKCE, e-mail verification, sign-in/sign-out and backchannel session revocation.
- The real TMDB Read Access Token is configured locally. Live discovery was checked successfully with 20 movies. The token only exists in the ignored local environment.
- Already working: discovering and searching movies/shows, title details, library with status, personal rating 1–100, favorites, private notes, filters, sorting, grid/list view and pagination; editing the profile, privacy and JSON export.
- Dark/light design, mobile navigation and global search with Ctrl/Cmd K exist.
- Build, types, lint, 13 unit tests, three browser flows and database checks passed locally. Details and limits are in VALIDATION.md.

Still planned are in particular episode/season progress, actual watch events and rewatches, public profiles, reviews, follows, activity feeds, shared lists, notifications, recommendations and extended statistics. The schema prepares some relations. The redesign must not present unimplemented actions or invented user numbers as working product elements.

## Design direction

A distinctive, personal identity rooted in film culture. A dark base with deep anthracite surfaces and deliberately used violet/indigo accents; a light design worked out to the same standard. Real posters and backdrops may carry the atmosphere.

The application should feel both emotional and practical: joy of discovery, orientation in large collections, fast daily tracking actions. Achieve high information density through good hierarchy, spacing and grouping. Readability on mobile devices takes precedence over tiny font sizes.

Avoid interchangeable SaaS card landscapes, a Netflix-like streaming appearance, oversized repeated hero banners, random gradients, excessive glass and decorative animations. Do not copy the AniList brand and proprietary design.

## Priorities

1. **Design system and app shell.** Consistent typography, color tokens, surfaces, spacing, radii, focus/hover/disabled states as well as buttons, inputs, dialogs, tabs and status displays. Rework desktop navigation, mobile navigation and search.
2. **Discovery with real data.** Movie/show posters, meaningful metadata, clear search and filter guidance, suitable information density and a distinctive editorial atmosphere. The current introductory banner illustration may be reworked or replaced.
3. **Title detail and library action.** Give poster/backdrop, title information and description a hierarchy. Make status, personal rating, favorite and private notes easy to reach. Clearly distinguish personal and community ratings.
4. **Library as the central tool.** Present large collections clearly; refine existing filters, status tabs, sorting, grid/list view and pagination. Treat future filters/bulk actions only as explicitly planned concepts, unless the assignment extends them functionally.
5. **Profile and identity.** Design the existing profile/privacy settings, export and account management consistently. Include the separate Keycloak appearance as well, without rebuilding sign-in templates or authentication protocols.
6. **States and accessibility.** Carefully design loading/skeleton, empty catalog, missing configuration, empty library, errors, long German titles, missing posters, anonymous and signed-in users. Preserve keyboard operation, visible focus, understandable labels, sufficient contrast and reduced motion.

## Routes and important files

| Area                      | Route / files                                                  |
| ------------------------- | -------------------------------------------------------------- |
| Discovery                 | /, /movies, /shows; apps/web/src/components/discover.tsx       |
| Title detail              | /media/[id]; apps/web/src/components/media-detail.tsx          |
| Library                   | /library; apps/web/src/components/library.tsx                  |
| Profile/privacy           | /profile; apps/web/src/components/profile.tsx                  |
| App shell and navigation  | apps/web/src/components/shell.tsx                              |
| Session and transport     | apps/web/src/components/providers.tsx; apps/web/src/lib/api.ts |
| Design tokens and styles  | apps/web/src/app/globals.css                                   |
| Shared UI                 | packages/ui/src/index.tsx                                      |
| Transport contracts       | packages/contracts/src/index.ts                                |
| Keycloak theme            | apps/identity/themes/taleshelf/login/                          |
| Credits / product roadmap | /about, /roadmap                                               |
| Original product vision   | docs/PRODUCT.md                                                |
| Architecture / next steps | docs/ARCHITECTURE.md; docs/ROADMAP.md                          |

## Technical boundaries

- Preserve existing API endpoints, data models, sessions and stored data. Work primarily in apps/web and packages/ui.
- Browser access stays same-origin through /api. No database access in the frontend and no credentials in browser bundles, screenshots, logs or Git.
- Keep OIDC, HttpOnly cookies, CSRF/origin checks and role checks. The browser receives no IdP admin access.
- Profiles start private. New movie and show entries follow the private default for a private profile; otherwise they start public within the profile and library permissions. Private notes remain limited to the owner's view.
- Use real TMDB data; do not replace existing error/empty states with static movie lists. Respect attribution.
- No database reset, no volume deletion and no unnecessary Keycloak restarts. The user may already be signed in.
- Small changes only need a targeted rebuild of the affected service. A Docker restart alone does not load source changes into an image that has already been built.

## Working locally and acceptance

App: http://localhost:4180 · Keycloak: http://localhost:4181 · local mail: http://localhost:4182.

For a new checkout, first run pnpm env:init and docker compose up -d --build --wait. TMDB requires your own local Read Access Token; do not take environment files from other projects. Keep the existing local .env.

After web changes: docker compose up -d --build web. For pure API/worker changes, build the respective services selectively.

Check the redesign on desktop and mobile and in dark/light, at least at widths of 1440 and 390 pixels. Preserve the core flows with real data: search → open title → sign in → save/edit entry → filter library → change profile → sign out. Also do not break registration with verification mail and central session revocation.

Run the checks from README.md; for visual changes, review new screenshots. Do not treat passed checks as a replacement for actually looking at the layout.

## Expected result

An implemented, visibly better app with a coherent identity and an easy-to-use library; reusable components/tokens; working desktop/mobile views and honest states. Finish with a short explanation of which design decisions were implemented, how they were checked and which product features remain planned.
