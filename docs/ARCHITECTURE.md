# Taleshelf · Architecture and boundaries

As of November 8, 2026, with dated additions. The first delivery was the executable foundation; the complete product scope is in the [roadmap](ROADMAP.md). References: LedgerFlow (`ARCHITECTURE.md`, `AUTH.md`) and Kurslink's architecture and OAuth/API hardening documents, exclusively as read-only architecture templates. No credentials or business data were taken over; the implementation does not assume local paths of these reference projects.

**Additions since then:**

- The [developer panel](DEVELOPER.md) registers external OAuth clients at the Taleshelf origin. External grants allow read access to the own library and watch history through `/api/v1/me`. Taleshelf's own sign-in stays with Keycloak.
- TMDB account connections extend the metadata integration with encrypted v3 sessions and an optional import/two-way sync for ratings, favorites and watchlist. Authentication, privacy, conflict rules and limits: [TMDB accounts](TMDB_ACCOUNTS.md). The hardening uses permanent preview/job rows within the API's data boundary, directions per field and conflict priority, confirmed single accesses and renewable processing locks. The worker receives no personal tables or session keys for this.
- November 13, 2026: the [books context](BOOKS.md) uses its own data models for works, editions and reading. The originally considered extension of the movie/TV aggregate was deliberately not made: existing contracts assume TMDB, runtimes and episodes. Provider snapshots, permanent response cache and local corrections stay separate.
- Since 0.14 (November 23, 2026), a source registry feeds several book sources (Open Library, DNB, Hardcover, Google Books) through normalized `BookSourceRecord`s; `BookSource` keeps one snapshot per source, and a pure merge function in `@taleshelf/contracts` materializes work and edition including the origin of each field (see [source architecture](BOOKS.md#sources-architecture-014)). Redis coordinates Open Library calls with a minimum interval of 1,250 ms. The books interface bundles catalog, personal library and contributions under `/books`.
- November 2026: `apps/support` and `apps/staff` are independently built Next.js applications on their own support origin (locally `:4185`, in production `support.taleshelf.app`). A separate support API/BFF process only starts authentication and support modules. The Keycloak realm stays shared; `taleshelf-support` has its own redirects, encryption keys and session cookies. The main API only provides a narrow read bridge for roadmap, FAQ and profile badges. Shared data models stay versioned and transactionally connected. Roles and operation are documented in [Support and staff](SUPPORT.md).

## Decision before the implementation

A pnpm/Turborepo monorepo with Next.js App Router, NestJS, Prisma 7 with the PostgreSQL driver adapter, PostgreSQL, Redis, BullMQ and an independently deployable Keycloak. A modular monolith keeps transactions and operation understandable; only web, API, worker and identity are separate processes. No premature split into microservices. Docker Compose builds all services reproducibly; Caddy provides a shared app origin. Production requires TLS and separate operating secrets.

```mermaid
flowchart LR
  B[Browser] --> G[Caddy / TLS]
  G --> W[Next.js web]
  G --> A[NestJS REST / BFF]
  B --> I[Keycloak OIDC]
  A --> I
  A --> P[(Taleshelf PostgreSQL)]
  A --> R[(Redis: sessions / limits / jobs)]
  A --> RC[(Redis cache: TMDB / LRU)]
  J[BullMQ worker] --> R
  J --> P
  J --> T[TMDB]
  A --> T
  I --> IP[(Identity PostgreSQL)]
```

## Modules and dependencies

| Context          | Responsibility                                        | Allowed dependencies                                             |
| ---------------- | ----------------------------------------------------- | ---------------------------------------------------------------- |
| Web              | Presentation, search, forms, navigation               | HTTP contracts, UI; no database or IdP admin API                 |
| Auth             | OIDC, sessions, CSRF, roles                           | Keycloak, Redis, profile provisioning                            |
| Profile          | Handle, bio, privacy                                  | App database, audit                                              |
| Catalog          | Normalized metadata, discovery                        | Provider adapters, database, Redis                               |
| Library          | Entries, personal ratings                             | Catalog IDs, database, auth                                      |
| Worker           | Metadata refresh, e-mail delivery                     | BullMQ, providers, database (aggregates/limited functions), SMTP |
| Tracking         | Watch events, episodes, show progress                 | Library, catalog, transactions                                   |
| Social / reviews | Friends, follows, reviews, interactions, moderation   | Auth, app database, shared visibility rules                      |
| Analytics        | Platform statistics (`/site-stats`) and user rankings | Precomputed analytics tables, nightly job at 02:00 UTC           |

`packages/contracts` contains Zod schemas and transport types; `database` is server-only; `config` validates the environment; `utils` holds pure domain functions; `ui` contains accessible design primitives. Web never imports the API or Prisma.

The Next.js routes live in `apps/web/src/app`. Components and their styles live in topic folders under `apps/web/src/components`, such as `books`, `community`, `library` and `parties`. Reusable presentation lives under `components/shared` or in `@taleshelf/ui`. Library and watch parties separate page composition, inputs, queries and list views.

The API checks session and CSRF centrally for write requests. Routes for anonymous calls, OAuth or invitation links explicitly declare their own validation. Web, support and staff bind their scripts to a nonce per response through the Content Security Policy.

## Data model

UUIDs are the internal IDs. `User` references `(issuer, subject)` uniquely; e-mail is not an identity key. A user has exactly one profile and at most one `UserMediaEntry` per title. Metadata (`Media`, `ExternalReference`, `Genre`, `Season`, `Episode`) and user data (`UserMediaEntry`, `EpisodeProgress`, `WatchEvent`, `CustomList`) are separate.

Season and episode numbers are unique within their parents; specials have season 0. A watch event is a record of its own; the runtime is frozen at the time of watching. In addition, an episode has exactly one current progress state per user. Ratings are integers from 1 to 100; the personal scale (`User.scoreFormat`) only affects input and output. Database checks secure ranges and title/episode membership in addition to Zod. Movie and show references with the same TMDB ID space are separated through `(provider, type, externalId)`. Titles are not deleted as long as user data points at them.

**Visibility.** New profiles and their section permissions start private. If no visibility is given, a database trigger sets new movie and show entries to `PRIVATE` for a private profile and to `PUBLIC` otherwise. Existing values and explicitly chosen visibilities are kept. An update without a visibility field keeps the existing choice. Personal endpoints derive the owner exclusively from the session. Making a profile visible never automatically publishes private notes, lists or entries. All social endpoints (`/users/:handle/...`, `/activity`) resolve the owner through the same rule (`users/access.ts`: self; no block in either direction; PUBLIC; FOLLOWERS exclusively for confirmed friendships (`Friendship.acceptedAt`), regardless of follows). Private, blocked and unknown profiles all answer with 404. Friends-only profiles show strangers a minimal profile shell for requests; locked sections return no user data. Private titles, private lists, their watch events, notes and the diary are never served to others.

**Deletion.** When an app account is deleted, personal data is removed by cascade. Support requests and the staff audit are detached from the account and cleaned up according to the [retention periods](SUPPORT.md#retention). Deletion at the external IdP remains a separate account action.

**Content.** Bios are never rendered as HTML; external media is only allowed as https links. For this, the CSP allows `img-src https:` and `media-src https:`; scripts, frames (only youtube-nocookie) and connections stay restricted. Internal links in texts are limited to fixed app paths (`/media/…`, `/person/…`, `/u/…`, `/community/…`). The web app serves its font (Figtree) itself; builds and visits need no connection to Google. Profile pictures are stored as `UserImage` in PostgreSQL and served with content type, `nosniff`, `sandbox` CSP and a versioned `private` cache header.

**Milestones** are derived from watch events, entries, lists and follows; `UserMilestone` only stores the first unlock date and is not the source of truth for counters; `User.featuredMilestones` only holds the pinned categories, the displayed level is always recalculated.

**Communities.** Posts and comments of open communities are public. Closed communities grant access through membership and, in official communities, through the staff role. Notifications and public profile statistics respect the read permission. Writing requires a session and CSRF. Deleted posts and comments lose their text but remain as placeholders for replies; nobody sees removed content, not even through the API. The API returns poll results only after the own vote, after the poll has ended or to the author.

**Popularity and rankings.** Taleshelf popularity is based on aggregates: the worker only has read access to the view `MediaPopularitySignal` (one row per title, no people) and write access to `MediaPopularity`, not to watch events, lists or reviews. Platform statistics (`/site-stats`) and public member rankings (`/rankings`) likewise use precomputed analytics tables (`SiteStatsSnapshot`, `SiteStatsHistory`, `UserRanking`): at startup and nightly at 02:00 UTC (`0 2 * * *`), the worker exclusively reads the aggregate views `SiteStatsSignal`, `SiteStatsDailySignal`, `SiteCommunitySignal`, `SiteCommunityDailySignal` and `UserRankingSignal` and still has no read access to `"User"`, `"WatchEvent"` or `"UserMediaEntry"`. Member rankings count every movie and every episode only once per member (runtime of the first viewing); rewatches, whether tracked or entered as a number, only count towards the own statistics and the platform totals. Title rankings and discovery by Taleshelf data read `MediaStats`, which the worker rebuilds hourly from the aggregate view `MediaStatsSignal` (only public entries of public profiles, no people).

**Personal statistics** (`/library/stats`, `/users/:handle/stats`) are precomputed in `UserStatsSnapshot` (per user and variant of audience, media type and language). Statement triggers on `UserMediaEntry` and `WatchEvent` increase `UserStatsVersion`, also for imports and bulk actions; a snapshot is only served while version, local calendar day and time zone match, otherwise it is computed live once and stored. After write requests, a BullMQ job (`taleshelf-user-stats`, 5 s, one job ID per user) bundles the precomputation of the own views. It runs in the API process because the worker deliberately has no access to personal tables. Page views only end up in Redis as a HyperLogLog with a salt that changes daily.

<a id="live-notices"></a>**Live notices.** Triggers on `Notification` and `Friendship` send a signal through PostgreSQL `NOTIFY` (`taleshelf_notices`, account ID and "new" or "change", no content), whoever wrote the row. Each API instance listens on one dedicated connection and passes the signal to the open tabs of that account (`GET /api/me/notifications/stream`, server-sent events, at most six per account and 15 minutes per connection, after which the tab connects again with a fresh session check). The tab then loads the numbers through the normal endpoints. Tabs in the background are not connected; without a connection, the bell asks once a minute as before. Declining a friend request sends no signal to the person who asked.

**Mail.** Notifications are created in the API only, and only if the recipient has enabled the type; notification e-mails are fully rendered there (names without control characters, HTML escaped) and handed over as a BullMQ job, so the worker still may not read any tables with personal data. Jobs with an address are deleted immediately after success and seven days after a final failure. `User.email` is only taken from a confirmed `email_verified` claim, updated with every sign-in and deleted with the account. All mails share one HTML frame, `renderMailLayout` in `packages/utils/src/mail.ts`; the login server has the same frame as a theme ([Identity](../apps/identity/README.md#e-mails)). The banner is one public picture for everyone, without tracking.

The migration image contains only Prisma, schema and migrations; database checks run in the `dbtools` service, which is built on demand.

## Sign-in and sessions

External sign-in through Google, Hardcover and Trakt runs through the same Keycloak realm. Sign-in and data sync use independent approvals. Provider registration, linking and account recovery are described in [Identity providers](IDENTITY_PROVIDERS.md).

1. The API generates state, nonce and PKCE S256. A short-lived one-time transaction is stored in Redis, bound to an HttpOnly cookie.
2. The browser is redirected to Keycloak. Registration, verification, password reset and MFA stay there.
3. The callback consumes the transaction atomically and checks state, nonce, PKCE and OIDC response with `openid-client`. Signature, issuer and API audience of the access token are additionally validated with `jose`.
4. Provisioning is based exclusively on the validated `(iss, sub)`; the handle is generated with a low risk of collisions. A new account continues at `/onboarding`, where the member picks the final handle; hand-overs to `/api` and `/oauth` are never interrupted. No passwords in the app.
5. The browser only receives a random HttpOnly session identifier. The Redis key uses its SHA-256 hash. ID and refresh tokens of the IdP are kept on the server, encrypted with AES-256-GCM; no tokens in local storage.
6. Writes require the correct origin and a CSRF header bound to the session. Sign-in transactions expire after ten minutes.
7. The app session follows the Keycloak session: without "Remember me" it ends after eight hours at the latest and the cookie ends with the browser; with "Remember me" it ends after 30 days of inactivity or after 90 days at the latest (persistent cookie). At most every five minutes, the next request renews the tokens through the refresh token grant (rotating, only once at a time through a Redis lock). This extends the lifetime, applies changed roles and ends sessions of blocked, deleted or signed-out accounts (`invalid_grant`). If Keycloak is briefly unreachable, the session stays and is checked again after one minute; without a successful check for 24 hours it ends. Staff/realm rights apply for at most ten minutes after the last successful check. Backchannel logout ends matching sessions immediately.
8. Logout deletes the app session before redirecting to the OIDC end session endpoint.

E-mail verifications can be completed in another tab or browser. If the one-time transaction is missing at the callback or has already been consumed, no code is accepted without a binding. Browsers with an existing app session go to the settings; otherwise `/auth/continue` leads to a new sign-in with state, nonce and PKCE after an explicit click. API calls still receive HTTP 401. An IdP account that has already been created is kept.

The externally visible issuer and the internal container address may differ. A transport limited to exactly the configured issuer origin rewrites internal network addresses, never the expected issuer identity. HTTP is only allowed in local development. Production cookies are Secure and use the `__Host-` prefix.

## TMDB and jobs

Addition November 10, 2026: [import/export](DATA_TRANSFERS.md) uses a PostgreSQL outbox with BullMQ, title checkpoints, preview and conditional undo. The metadata worker receives no direct rights to personal tables; three narrowly limited database functions exclusively process transfers created by the API. API and worker share a Redis limit for TMDB (35/s by default, additionally at most 4/s for imports) and a common `Retry-After` cooldown.

Notification jobs contain a recipient ID. Before sending, the narrowly limited function `taleshelf_mail_recipient` checks the account, the current verified address and the opt-in, without giving the worker direct access to the user table. Unbound legacy jobs and mails older than seven days are discarded; a regular cleanup removes old jobs even if nothing else is sent. Account deletion removes matching waiting jobs.

A provider adapter uses a server-side bearer token exclusively. Zod validates responses. Cache keys contain media type, language, region and page. Discovery: 15 minutes. Details: 6 hours. Short timeouts, limited retries with backoff for 429/5xx; no retry of 401/403. Normalized data is stored locally, personal data never goes to TMDB. An hourly BullMQ job refreshes at most 50 outdated titles; unique job IDs and upserts make repetitions safe. Without a TMDB token, the interface shows an honest configuration state and imports no invented movies.

### Watch calendar (November 12, 2026)

`/calendar` (API `/api/calendar/week|season|releases`) exclusively reads precomputed tables; a request triggers no TMDB or TVmaze call. The queue `taleshelf-calendar` in the worker (concurrency 1, behind the shared TMDB limit) fills them. Targeted requests from the API (new shows and movies, a new country) use a separate queue `taleshelf-calendar-requests`, so they do not wait behind a long scheduled run; both share the same TMDB limit:

- **Shows** (every 6 h): tracked shows (watching, rewatching, planned, paused) through the aggregate view `LibraryMediaSignal`, which contains no people; details plus episodes of the last and next season. The API requests newly added shows specifically (deduplicated job ID); `Media.calendarCheckedAt` marks the state.
- **Air times** (optional, `TVMAZE_ENABLED`): TVmaze matching through the IMDb/TVDB ID (`Media.tvmazeId`), exact air time in `Episode.airsAt`. Only applied if the time is known and the date differs by ≤ 1 day; only show IDs are sent. Without a time, the TMDB date applies. An exact time determines the calendar day in the account's time zone.
- **Season charts** (daily; previous, current and next season following the AniChart scheme winter/spring/summer/fall): show premieres of the season plus the most popular shows with episodes in the season, sorted together by TMDB popularity and classified as `NEW`, `RETURNING` or `CONTINUING` (`CalendarSeasonEntry`). News, talk and soap formats are excluded. Older seasons are kept as an archive.
- **Movie releases** (daily): for each country in use (server region and confirmed account countries from `StreamingRegionSignal`), theatrical (release type 2/3) and digital releases (type 4) with the country's own date, three weeks back and four months ahead (`CalendarRelease`). The API requests a new country once.
- **Availability** (every 10 min): backfill of the provider snapshots through TMDB's small `watch/providers` endpoint, library titles first.

## Security and operating decisions

Mandatory configuration check, Nest module boundaries, Helmet, same-origin API, distributed rate limits, size limits, Zod, fixed external provider hosts, structured logs without cookies/tokens, health/readiness, separate identity database, migration before API start. Unprivileged app containers, reduced Linux capabilities and fixed image versions. No published database/Redis ports in normal operation. Production has its own Compose file with TLS; the development Keycloak only runs locally in dev mode. CI checks build, types, lint, tests, migrations and real sign-in/sign-out in Docker.

## ADRs

- ADR-001: Modular monolith with a separate worker; less operational complexity with clear domain boundaries.
- ADR-002: Keycloak instead of an own password/OIDC implementation; compatible with LedgerFlow and other OIDC providers.
- ADR-003: Opaque BFF sessions instead of browser tokens; central revocation and smaller token exposure, in return Redis is required infrastructure.
- ADR-004: PostgreSQL as the source of truth; Redis may lose metadata caches, but a Redis outage makes auth fail safely.
- ADR-005: Immutable watch events plus current episode progress; rewatches are explicitly separated in statistics.
- ADR-006: No fake integration path. Missing credentials and unimplemented features stay visibly documented.

Sources: [Keycloak containers](https://www.keycloak.org/server/containers), [hostname](https://www.keycloak.org/server/hostname), [openid-client](https://github.com/panva/openid-client), [Prisma 7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [TMDB attribution](https://developer.themoviedb.org/docs/faq). Package versions are resolved from the registry that is actually available and pinned in the lockfile; security audit and release check remain required before production use.

## Section permissions and drafts

`User.privacy` contains strictly validated visibilities for library/watched, statistics, activity, favorites, custom lists and social. Profile, section and title are each limited to the most restrictive permission. Pending requests and follows grant no access. Private titles are also removed from list covers, counters, feeds and other people's statistics. Notes and diary stay with the owner; public lists reveal no hidden tracking fields.

`User.quickAdd` is false by default. The + opens a local draft without a status; only saving writes the chosen status and visibility. Movie viewings and rewatch starts in the editor are also only executed on saving. The optional quick mode explicitly saves directly as planned. Dialogs keep Radix focus management and Escape; on mobile they add a pointer drag handle with safe area spacing and block closing while saving is in progress.

If an entry limited to friends or only oneself is removed, its memberships in own lists are removed as well. Without this step, losing the entry's permission could make the title visible on a public list. Watch events without an existing shared entry do not appear in other people's feeds or statistics either.
