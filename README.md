<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/banner-light.svg">
  <img alt="Taleshelf – Your Stories. Your Universe." src=".github/assets/banner-dark.svg" width="100%">
</picture>

<p align="center">
  <a href="https://github.com/CPUCloudCode/Taleshelf/actions/workflows/ci.yml"><img alt="Taleshelf checks" src="https://github.com/CPUCloudCode/Taleshelf/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/CPUCloudCode/Taleshelf/security/code-scanning"><img alt="CodeQL" src="https://github.com/CPUCloudCode/Taleshelf/actions/workflows/github-code-scanning/codeql/badge.svg"></a>
  <a href="LICENSE"><img alt="License: Elastic-2.0" src="https://img.shields.io/badge/license-Elastic--2.0-5a46e0?labelColor=1e2026"></a>
  <img alt="Source-available" src="https://img.shields.io/badge/source-available-9d90ff?labelColor=1e2026">
</p>

<p align="center">
  <img alt="Node.js 26 LTS" src="https://img.shields.io/badge/Node.js-26_LTS-5FA04E?logo=nodedotjs&logoColor=white&labelColor=1e2026">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white&labelColor=1e2026">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-ffffff?logo=nextdotjs&logoColor=white&labelColor=1e2026">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white&labelColor=1e2026">
  <img alt="NestJS 12" src="https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white&labelColor=1e2026">
  <img alt="Prisma 7" src="https://img.shields.io/badge/Prisma-7-5a67d8?logo=prisma&logoColor=white&labelColor=1e2026">
  <img alt="PostgreSQL 18" src="https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white&labelColor=1e2026">
  <img alt="Redis 8 and BullMQ" src="https://img.shields.io/badge/Redis-8_%C2%B7_BullMQ-FF4438?logo=redis&logoColor=white&labelColor=1e2026">
  <img alt="Keycloak 26 OIDC" src="https://img.shields.io/badge/Keycloak-26_%C2%B7_OIDC-4d9fd6?logo=keycloak&logoColor=white&labelColor=1e2026">
  <img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white&labelColor=1e2026">
</p>

<p align="center">
  <strong>A community-driven, source-available platform for tracking movies, TV shows and books.</strong><br>
  Built together, hosted centrally. One platform, one community.
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#run-it-locally">Run it locally</a> ·
  <a href="#brand-and-media-kit">Brand</a> ·
  <a href="#development-and-quality">Development</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="#license">License</a>
</p>

---

Taleshelf is a platform for movies, TV shows and books: track them, rate them, discover new ones and talk about them together. The Taleshelf team runs the official platform. The source code is public and may be used for development, testing and private self-hosting.

> **Formerly Filmary.** The app has been called Taleshelf since December 2026, because it covers books as well as movies and shows. The repository used to be `CPUCloudCode/Filmary`; old links redirect. Existing installations move without losing data by following [Moving from the former name](docs/OPERATIONS.md#moving-an-installation-from-the-former-name-filmary).

## Features

| Area                   | What it covers                                                                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Movies & TV shows**  | TMDB catalog with search, combinable filters and curated lists. Pages for titles, people, studios and networks, streaming availability (JustWatch via TMDB), trailers in YouTube's privacy-enhanced mode.                                                      |
| **Tracking**           | Episodes one by one or by season, +1 progress, rewatches and dated movie viewings stored as immutable watch events. Watch calendar with upcoming episodes, season overview, movie releases and a revocable iCal subscription.                                  |
| **Library**            | Status lists, any number of custom lists, favorites, a shelf with the four titles that matter most, private notes and a diary. Five rating scales on a common 1–100 base, episode ratings with a season matrix, spoiler protection based on your own progress. |
| **Books**              | Search across Open Library and the German National Library, optionally Hardcover and Google Books, plus direct ISBN lookup. Reading library with page progress, reviews, book lists, reading goals, Hardcover sync and moderated suggestions.                  |
| **Community & social** | Follows, friendships, blocking and an activity feed. Communities with posts, polls, nested replies, votes and moderation. In-app and e-mail notifications, configurable per type.                                                                              |
| **Statistics**         | Profile statistics with heatmap, distributions, genres, actors and box office totals. Platform statistics and rankings from precomputed aggregates.                                                                                                            |
| **Privacy & data**     | Visibility per profile section and per title (public, friends only, only me). Community values appear from five members upwards. Import with conflict rules and undo, selectable JSON export and complete account deletion.                                    |
| **Languages**          | Interface and TMDB data in German, English, French, Spanish and Italian, including the Keycloak sign-in.                                                                                                                                                       |
| **Support & staff**    | A separate support portal with tickets, FAQ, ideas, roadmap and release notes, plus a staff panel with roles and moderation.                                                                                                                                   |

Planned features and known limits are listed in the [roadmap](docs/ROADMAP.md).

## Architecture

Taleshelf is a **modular monolith** in a pnpm/Turborepo monorepo. Transactions stay traceable in one database; only processes with a job of their own run separately: web, API, worker, identity and the support portal. Docker Compose builds all services reproducibly.

```mermaid
flowchart LR
  B([Browser])

  subgraph app [App origin]
    G[Caddy gateway] --> W[Web<br/>Next.js]
    G --> A[API / BFF<br/>NestJS]
  end

  subgraph support [Support origin]
    SG[Caddy gateway] --> SP[Support<br/>Next.js]
    SG --> ST[Staff<br/>Next.js]
    SG --> SA[Support API<br/>NestJS]
  end

  subgraph identity [Identity]
    K[Keycloak<br/>OIDC] --> KP[(Identity<br/>PostgreSQL)]
  end

  subgraph background [Background]
    M[Migrate<br/>Prisma]
    J[Worker<br/>BullMQ]
  end

  subgraph data [App data]
    P[(PostgreSQL)]
    R[(Redis<br/>sessions, queues)]
    RC[(Redis cache<br/>TMDB)]
  end

  X[[Metadata providers<br/>TMDB, Open Library, DNB,<br/>Hardcover, Google Books, NYT]]
  S[[SMTP]]

  B --> G
  B --> SG
  B --> K
  A --> data
  SA --> data
  J --> data
  M --> P
  A -. OIDC .-> K
  SA -. OIDC .-> K
  A --> X
  J --> X
  J --> S
  K --> S
```

### Services

| Service                                              | Technology             | Responsibility                                                                                                      |
| ---------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `gateway`                                            | Caddy 2                | Shared app origin: `/api/*` goes to the API, everything else to web. In production with TLS and the alpha password. |
| `web`                                                | Next.js 16, React 19   | User interface. Talks to the API through the HTTP contracts only, never to the database or the IdP admin.           |
| `api`                                                | NestJS, Express 5      | REST API and BFF: OIDC sign-in, sessions, CSRF, roles and domain logic. OpenAPI at `/api/docs`.                     |
| `worker`                                             | BullMQ                 | Metadata refresh, calendar, aggregates and e-mail delivery, without access to tables holding personal data.         |
| `migrate`                                            | Prisma 7               | Applies forward migrations before API and worker start.                                                             |
| `support-gateway`, `support`, `staff`, `support-api` | Caddy, Next.js, NestJS | Support portal and staff panel on their own origin, with their own OIDC client and sessions.                        |
| `identity`                                           | Keycloak 26            | Registration, sign-in, e-mail verification, password reset and MFA.                                                 |
| `postgres`, `identity-db`                            | PostgreSQL 18          | App data with separate roles for migrator, app and worker, and the Keycloak database.                               |
| `redis`, `redis-cache`                               | Redis 8                | Sessions, rate limits and queues without eviction, and a separate LRU cache for TMDB responses.                     |

The API has no subdomain of its own: in production it runs at `https://taleshelf.app/api`, the developer API at `https://taleshelf.app/api/v1`. The reasons are in [Deployment](docs/DEPLOYMENT.md#domain-and-dns).

### Monorepo

```text
apps/
  web/            Next.js user interface
  api/            NestJS API and entry point of the support API
  worker/         BullMQ worker
  support/        Support portal (Next.js)
  staff/          Staff panel (Next.js)
  identity/       Keycloak image, realm import and themes
  mobile/         Capacitor shell for Android and iOS
  desktop/        Tauri shell for Windows, macOS and Linux
packages/
  contracts/      Zod schemas and transport types shared by web and API
  database/       Prisma schema, migrations and client (server only)
  metadata/       TMDB and book source adapters, shared rate limiter
  config/         Environment validation and health checks
  ui/             Accessible design primitives and the brand source (brand.ts)
  portal/         Shared building blocks for support and staff
  utils/          Pure domain functions
infrastructure/   Dockerfile, Caddy, database init and deployment
scripts/          Setup, release, test and operations scripts
tests/            Unit, database and browser tests
docs/             Product, architecture, operations and release notes
```

### Security and privacy by design

- **OIDC as a BFF:** Authorization Code with PKCE, state and nonce. Signature, issuer and audience are verified. The browser only receives a random HttpOnly session identifier; the IdP tokens stay on the server, encrypted with AES-256-GCM.
- **Write requests** require an origin check and a CSRF header bound to the session. Backchannel logout and a distributed rate limit complete the picture.
- **Database boundaries:** migrator, app and worker use separate roles. The worker reads aggregate views only, no user data.
- **Visibility** is resolved by the same rule for every social endpoint. Private notes and the diary are never served to anyone else.
- **Runtime:** the Node services run as UID 65532 in a distroless image without shell or package manager. Images contain neither secrets nor server addresses.

Details, data model and decisions: [Architecture](docs/ARCHITECTURE.md).

## Run it locally

Requirements: Docker Desktop with Linux containers, Node.js 22.12+ and pnpm 9.4.0. If Windows PowerShell blocks npm scripts, use `npm.cmd`.

```powershell
pnpm env:init
docker compose up -d --build --wait
node --env-file=.env scripts/configure-identity.mjs
```

`pnpm env:init` creates a git-ignored `.env` with independent random secrets and never overwrites an existing configuration. `configure-identity.mjs` sets up what a realm import cannot: the second factor (authenticator app, security key, recovery codes) in the sign-in flow, self-service in the settings and the passkey policy. The script is idempotent and leaves existing accounts and sessions unchanged.

| Service                            | Address                                |
| ---------------------------------- | -------------------------------------- |
| Taleshelf                          | http://localhost:4180                  |
| Support and ideas                  | http://localhost:4185                  |
| Staff panel                        | http://localhost:4185/staff            |
| Keycloak                           | http://localhost:4181                  |
| Mailpit (verification/reset mails) | http://localhost:4182                  |
| OpenAPI                            | http://localhost:4180/api/docs         |
| Readiness                          | http://localhost:4180/api/health/ready |

- **Account:** "Sign in → Register" creates a real Keycloak account. Open the verification link in Mailpit, then set the password. There are no demo users or default passwords.
- **Real movie data:** set the TMDB API Read Access Token as `TMDB_ACCESS_TOKEN` in `.env` and run `docker compose up -d api worker`. Without a token the catalog deliberately stays empty.
- **Book sources:** Open Library and DNB work without a key. Hardcover, Google Books and NYT are optional, see [Books](docs/BOOKS.md#sources-architecture-014).
- **Existing realm:** add the support client once with `node --env-file=.env scripts/configure-support-identity.mjs`. New realms import it automatically.
- **Public operation:** set the operator details `LEGAL_NAME`, `LEGAL_ADDRESS` and `LEGAL_EMAIL` first. If they are missing, `/imprint`, `/privacy` and `/copyright` say so openly.

**Installations from the Filmary days:** the Compose project is now called `taleshelf` and would start with empty volumes, and the Keycloak realm has a new name. Follow [Moving from the former name](docs/OPERATIONS.md#moving-an-installation-from-the-former-name-filmary) before starting the new version. Until the volumes have moved, pass the old project name: `docker compose -p filmary …`.

`docker compose stop` pauses the services without losing data. After code changes rebuild only the affected services, for example `docker compose up -d --build web` or `docker compose up -d --build api worker`.

## Brand and media kit

The mark shows two books on a shelf and a third one leaning against them: the story you are in the middle of. The name is written **Taleshelf**, one word with a capital T and a lowercase s.

All logo variants, app icons, colors and usage rules are in the app's media kit at `/brand` (locally http://localhost:4180/brand), including a ZIP download. The files also live in [`apps/web/public/brand/taleshelf`](apps/web/public/brand/taleshelf).

| Color        | Value     | Use                                          |
| ------------ | --------- | -------------------------------------------- |
| Violet       | `#5a46e0` | Accent, leaning book, app icon               |
| Violet, dark | `#9d90ff` | Accent on dark surfaces                      |
| Pale violet  | `#cfc8ff` | Leaning book on the violet app icon          |
| Ink          | `#15161b` | Books, shelf and lettering on light surfaces |
| Paper        | `#ecedf2` | Books, shelf and lettering on dark surfaces  |
| Night        | `#0e0f12` | Dark backgrounds                             |

The single source for mark, wordmark and colors is [`packages/ui/src/brand.ts`](packages/ui/src/brand.ts). After a change, `node scripts/brand-assets.mjs` regenerates favicons, PWA icons, the sign-in logos and the media kit. The native icons follow with `pnpm --dir apps/mobile native:assets` and `pnpm --dir apps/desktop native:icons`.

## Development and quality

```powershell
pnpm install --frozen-lockfile
pnpm format:check
pnpm check                 # Prisma client, build, typecheck, lint and unit tests
pnpm exec playwright install chromium
pnpm test:e2e              # browser tests against the running Docker stack
```

The year in review is only open in December. For browser tests in other months, set `YEAR_REVIEW_ALWAYS_OPEN=true` in `.env` and restart the API; CI does this automatically.

Every pull request to `main` has to pass the required check `foundation`. It consists of a secret scan of the Git history, a build of all images, formatting, types, lint, unit tests and package audit, an isolated stack with migrations, database integrity and privilege checks, the beta gate boundary and a real OIDC browser flow. `main` is protected and only updated by squash merge.

<details>
<summary>Host development, test data and checks without a local package installation</summary>

For development on the host, also enable the loopback ports:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis identity mailpit
pnpm build
node --env-file=.env node_modules/turbo/bin/turbo run dev
```

The host web server runs at http://localhost:3000, the API at http://localhost:4000. For sign-in tests the gateway origin `:4180` stays the default, because the entire app origin has to be consistent.

Without a TMDB configuration, tests tagged `@tmdb` are skipped. Tests tagged `@openlibrary` need `E2E_EXTERNAL_PROVIDERS=true`. For a release acceptance run set `E2E_REQUIRE_METADATA=true` and `E2E_EXTERNAL_PROVIDERS=true`; missing providers then count as failures. The suite only creates its own test accounts and removes them again.

The toolchain is also available as a Docker image:

```powershell
docker build --target checks -t taleshelf-checks:local -f infrastructure/docker/Dockerfile .
docker run --rm --memory=5g --cpus=2 -e NODE_OPTIONS=--max-old-space-size=2048 taleshelf-checks:local sh -c "pnpm format:check && pnpm typecheck && pnpm lint && pnpm test && pnpm audit --audit-level low"
docker compose run --rm --no-deps dbtools scripts/test-database.mjs
```

</details>

## Releases and operations

One GitHub Actions run per version builds the production images for GHCR and the apps for Windows, macOS, Linux, Android and iOS, and collects everything in a draft [GitHub release](https://github.com/CPUCloudCode/Taleshelf/releases). The server only pulls finished images. Configuration and secrets come from `.env.production` on the server at runtime and are never part of a build. Migrations only run forward, database volumes are never reset.

[Deployment](docs/DEPLOYMENT.md) · [Native apps](docs/APPS.md) · [Operations, backup and restore](docs/OPERATIONS.md) · [Support and staff](docs/SUPPORT.md)

## Documentation

| Document                                         | Content                                                   |
| ------------------------------------------------ | --------------------------------------------------------- |
| [Product](docs/PRODUCT.md)                       | Vision, technology, design direction and product scope    |
| [Architecture](docs/ARCHITECTURE.md)             | Modules, data model, sign-in, sessions and ADRs           |
| [Roadmap](docs/ROADMAP.md)                       | What is implemented, calculation rules and next steps     |
| [Books](docs/BOOKS.md)                           | Book sources, data model and the providers' license rules |
| [Import and export](docs/DATA_TRANSFERS.md)      | Formats, matching, conflict rules and undo                |
| [TMDB accounts](docs/TMDB_ACCOUNTS.md)           | Account connection, sync and privacy                      |
| [Developer API](docs/DEVELOPER.md)               | OAuth clients, scopes and personal access tokens          |
| [Identity providers](docs/IDENTITY_PROVIDERS.md) | Sign-in with Google, Hardcover and Trakt                  |
| [Support and staff](docs/SUPPORT.md)             | Portal, roles, tickets and moderation                     |
| [Deployment](docs/DEPLOYMENT.md)                 | Releases, VPS, capacity, TMDB budget and e-mail           |
| [Native apps](docs/APPS.md)                      | Android, iOS and desktop: build, sign-in, updates         |
| [Operations](docs/OPERATIONS.md)                 | Backup, restore, roles and observability                  |
| [Mail with Resend](docs/RESEND.md)               | Set up, test and maintain production mail delivery        |
| [Repository](docs/REPOSITORY.md)                 | Branch rules, checks and security settings                |
| [Release notes](docs/releases)                   | Changes per version                                       |

## Security

Please report suspected vulnerabilities confidentially through [GitHub's private vulnerability reporting](https://github.com/CPUCloudCode/Taleshelf/security/advisories/new), not as a public issue. Details are in the [security policy](SECURITY.md).

## License

Taleshelf's source code is licensed under the [Elastic License 2.0](LICENSE) (`Elastic-2.0`). You may read, fork and modify it and use it for development, testing and private self-hosting. The license does not allow providing Taleshelf to third parties as a hosted or managed service that gives them access to a substantial set of its features.

The license grants no rights to Taleshelf or third-party trademarks; how the name and logo may be used is described in the [media kit](#brand-and-media-kit). Fonts, dependencies, catalog data, posters and covers are subject to the terms of their owners: [third-party notices](THIRD_PARTY_NOTICES.md).
