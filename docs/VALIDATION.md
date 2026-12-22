# Validation log · started November 8, 2026

A dated record of what was checked and with which result. Each section describes the state at that time.

## Addition of November 28, 2026: TMDB sync hardened

- Complete `pnpm check` in the Docker toolchain passed: build, strict type check,
  ESLint and 386 unit tests in 49 files. The check container uses 5 GB of RAM with a 2 GB
  Node heap; the previous container limit of 2 GB ended the large API type check with a heap OOM.
  The check command in the README has been adjusted accordingly; the runtime services receive no new limit.
- 57 targeted tests for TMDB, budget and translations passed, including directions and
  priorities, removal opt-in, disabled fields, complete pagination of 900 movies,
  unknown write outcome, competing changes, review source check, lease loss,
  expired previews, key change and a profile badge that can be saved independently.
- Chromium flows for the TMDB connection and complete account deletion passed. The UI check
  covers choosing directions, saving the badge immediately without losing the preview, review options,
  preview before applying, canceling and the desktop/mobile layout. Approval URL and security
  boundaries use the real API; connected UI states are test responses only.
- Database tests passed: only one active run per account, no personal read permissions for
  the worker, export without session keys and cascading cleanup including tasks.
- Large library test with a real local DB passed: 900 existing movies, 37 shows and
  20 additional TMDB test titles, 957 stored plans, resuming after a new DB client,
  a lost write response, parallel editing, private review drafts, protection of deleted
  drafts and unchanged episodes and viewings. The badge is checked through the real profile API.
- Both migrations applied locally; only API and web updated, no data resets.
  All test records removed. A personal TMDB approval and a live transfer of a real
  user account were not carried out. `pnpm format:check` still only reports
  the deviation in `apps/web/src/i18n/messages/copyright.ts` that existed before.

## Addition of November 28, 2026: TMDB account connection

- `pnpm check` passed: complete build, type check, ESLint and 357 unit tests.
  The four edge case tests added afterwards are included in the final targeted run:
  32 tests for TMDB, budget and translations passed.
- Two Chromium flows against the local Docker stack passed: TMDB settings with a
  real approval URL, CSRF, callback errors, desktop/mobile and footer; complete account deletion.
- `scripts/test-tmdb.mjs` passed: unique account connection, settings constraints,
  app/worker permissions, export without session keys and deletion cascades.
- All files edited for the task are formatted; the overall check
  `pnpm format:check` reports an existing deviation in
  `apps/web/src/i18n/messages/copyright.ts`.
- Migration applied locally; only API and web restarted, both healthy. No data resets.
  A personal TMDB consent and the following live sync were not carried out;
  connected UI states and data transfers only use isolated test responses.

## Addition of November 22, 2026: beta hardening

After the last Guava/gateway fixes, four further browser flows passed for
OIDC, registration/mail, complete account deletion and support/staff SSO (4/4).

The code/deployment findings that were open before have been corrected. The following evidence applies
to the local working state checked at that time. The current owner configuration is in the
[operations manual](OPERATIONS.md#setting-up-the-staff-owner).

| Check                                         | Result                                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Builds, strict type check, ESLint, formatting | Passed; builds in series or with limited parallelism                                                                                            |
| Unit tests                                    | 310 tests in 43 files passed                                                                                                                    |
| Production dependencies                       | `pnpm audit --prod --audit-level low`: no known npm findings                                                                                    |
| Complete Chromium suite                       | 61/61 passed, real TMDB/Open Library data, both release provider flags active                                                                   |
| Final minimal Node/DB images                  | Additionally 8 critical browser flows passed: OIDC, registration/mail, account deletion, books, support/staff and HTTP error boundaries         |
| Database                                      | Integration script, transfers and 42 book assertions passed; all 8 SQL files passed                                                             |
| Fresh installation                            | Hardened PostgreSQL image initialized without root, all 60 migrations and all 8 SQL files passed                                                |
| Fresh production IdP                          | Optimized identity image started; deletion action, role inheritance, verification and password reset setting checked                            |
| Backup/restore                                | Real local app/identity dumps restored into separate volumes, central row counts compared; after the restore preparation all 8 SQL files passed |
| Beta gateway                                  | Real production matchers with missing/wrong bearer credentials, all hosts, manipulated paths, valid Basic Auth and open mode passed             |

Fixed were in particular the missing realm deletion action, the continued use of
privileged roles during a longer IdP outage, mail jobs that were not cleaned up, insufficient
Redis readiness, cache usage in the session/queue store, raw parser error messages
and error paths containing secrets. The production configuration requires operator details,
real metadata and SMTP; containers have resource/log limits. A restore needs
the preparation described in `OPERATIONS.md`: fresh default grants must not leave
additional app permissions behind. An arbitrary bearer header no longer opens the
beta password gate.

All eleven production images (including separate support/staff and migration images)
were checked in series with Trivy 0.76.2 against the data available on November 22.
Result: no critical findings and no more high findings with a fix offered in the
scanner. No findings were hidden through an ignore list. This does not mean
general freedom from CVEs; the following vendor findings remain documented:

- The six minimal Node services each contain the OpenSSL QUIC finding
  `CVE-2026-124709`. OpenSSL itself rates it as low; the services run
  no OpenSSL QUIC server. The scan offers no corrected distro package.
  [Vendor notice](https://openssl-library.org/news/vulnerabilities/).
- Caddy still contains `go-jose/v3` with `CVE-2026-116587`, without a fix for this major branch.
  The checked configuration accepts no third-party JWKs, has no PKI/ACME server route
  and disables the admin API. This assessment only applies to this configuration;
  a later extension needs a new assessment.
  [Maintainer advisory](https://github.com/go-jose/go-jose/security/advisories/GHSA-mgcc-cww5-fp2q).
- Keycloak contains five Red Hat findings without an offered fix: four on SQLite, which is
  not used as the database with `KC_DB=postgres`, and `CVE-2026-91403` on the
  JDK chain of trust (vendor status `will_not_fix`). The outgoing TLS/SMTP chains of trust
  that are actually used must be checked on the VPS too.
- The one-time migration image contains 49 distro reports without an offered fix,
  including libraries counted several times. It provides no HTTP service,
  processes versioned migrations and then exits. JavaScript
  dependencies show no high/critical findings there either.

Guava was raised to 33.7.2-jre in the identity build with a checked SHA-256; the repeated
Java scan is without high/critical findings. Caddy's `x/net` was corrected to 0.62.0.
After a package update and removing the unneeded `gosu`, the database image has
no high/critical findings. PostgreSQL and Redis stay on their previous
major versions; existing data and sessions were kept.

Raw reports and local check logs are git-ignored under `.local/beta-fixes/`.
The assessment does not replace a check of the release digests built later. A successful
GitHub Actions run of this working state was neither triggered nor claimed.
Still missing for the specific VPS are DNS/TLS, real SMTP delivery, firewall,
load/resource evidence, monitoring/test alarm, encrypted offsite backup and
its real restore as well as the details supplied by the operator. The binding
acceptance task is in `docs/VPS_BETA_ACCEPTANCE_PROMPT.txt`. Only release publicly after this
acceptance; build the images for it outside the server with the release script.

At that time, only the preparation of the environment had been requested. `docs/VPS_CODEX_PROMPT.txt`
applies to it; release and deployment need a separate request.

## Addition of November 15, 2026: shared state before versioning

The complete current source state was built with the documented Docker toolchain:
all workspace builds, strict type check, ESLint and **247 unit tests in 33 files**
passed. The complete format check passed on the host and in the check image;
`pnpm audit --prod --audit-level low` reported no known vulnerabilities. The local
Compose file and the production overlay were checked structurally with `config --quiet`;
only temporary check values were used for the production example.

The database integration and all four SQL checks for books, support, streaming and
season completion notices passed against the existing local stack. The SQL fixtures
were rolled back. All **47 applied migration files** were compared with the stored
checksums; there were no deviations. Trailing blank lines in six migrations that
had already been applied therefore stay unchanged. There was no database/volume reset.

A scan of the 377 files intended for versioning against the twelve secret values actually
configured locally and for keys, known token formats and local artifacts
had no findings. Configurations with secrets, generated files, test reports and
local tools stay ignored. Reference paths that depend on a developer's machine were removed from
the architecture documentation.

The complete Chromium run in the Linux check container initially passed **36 of 38
scenarios**. The two remaining cases hit the shared real auth limit. The
notification test now also considers HTTP 429 in the callback and starts a new
bound OIDC sign-in after `Retry-After`; the support test receives its own
auth time window. The security limits of the app stay unchanged. The support rerun
also uncovered outdated running portal images: only `support-api`, `support` and `staff`
were updated from the checked source state. The version check uses the shared
contract instead of a hard-coded old release number. Both targeted reruns
then passed, including moderation blocks and separate SSO sessions.
This gives evidence for **all 38 scenarios across the overall run and the reruns**.

Because of stalling Next builds and a timeout when tearing down browser contexts, the
Windows checks were replaced by the documented Docker toolchain. Tests and reports are
only in ignored local directories. The 49 exactly logged local
test identities had already been removed after the test hooks; 43 remaining app test profiles
were cleaned up based on the same subject IDs. Existing accounts, data and sessions
were kept.

## Addition of November 13, 2026: books backend

The additive migration `202611130002_books` is applied locally. The sanctions migration that
was still open was applied as well, as a prerequisite of the existing auth backend.
Only the main API was restarted; web, worker, support, identity and
persistent data/sessions were kept. All services report healthy.

`pnpm check` passed with the README Docker toolchain: complete workspace build,
type check, ESLint and **220 unit tests in 29 files**, including 15 new book tests.
The final lint correction of the metadata file was mounted read-only from the
workspace in the check container. `pnpm format:check` passed in the container and on the host.
The complete Windows Next build was replaced by the Docker check because it ran
slowly.

`scripts/test-books.mjs` passed **42 checks** as the restricted API database role
against real PostgreSQL and Redis: moderation of a person's own books, ISBN uniqueness and
checksums, assignment of editions, search for German edition titles and ISBN,
competing revisions, private notes/reviews, blocks, moderation blocks,
local corrections despite a provider refresh, permanent cache, parallel fetches,
outage fallback, export and account deletion. No external book queries
were made; only our own temporary fixtures were created and removed.

`tests/database/books.sql` passed as a rolled-back transaction: a complete
account export with the person's own book data and referenced metadata, no notes of others
and still no direct read permissions of the worker on personal book tables.

`pnpm test:e2e tests/e2e/books.spec.ts` passed in the final local stack: real
Open Library search and import including a German edition/cover, idempotent import,
local German title search, OIDC, CSRF, roles, reading progress, review permission,
reviewable metadata suggestions, own export and deletion. A first run passed
the domain assertions but failed when closing the browser contexts in the
afterAll hook. The contexts are now closed within their test; the
final run passed in 14.6 seconds. Test accounts and personal test data
were removed. The really imported Harry Potter work stays in the local catalog.

A books interface was deliberately not implemented at that time. Limits and API contracts:
[Books](BOOKS.md).

## Addition of November 12, 2026: independent support origin

`apps/support`, `apps/staff` and the support BFF were built separately and started locally under `http://localhost:4185` and `/staff`. The main app stays on port 4180. Support has its own Keycloak client, its own HttpOnly cookies and its own session key. The main API returns 404 for staff/ticket administration; the support API returns 404 for library access.

`pnpm check` in the Docker check image passed builds, type check, ESLint and **202 unit tests in 28 files**. Additional tests check cross-app links, the binding of sessions to their OIDC client and safe Markdown links. The format check passed. The last linking of canonical portal paths was additionally tested specifically and built into the frontend images.

The browser flow in `tests/e2e/support.spec.ts` passed with real local IdP test accounts: sign-in to Taleshelf, then support SSO without entering the password a second time, identical account ID with separate CSRF/cookie values, rejection of a Taleshelf session copied into the support cookie, roles, private tickets, moderation, ideas, votes, profile award, FAQ/roadmap, release notes, support form and redirection of old URLs. The position of the admin badge to the right of "Public" was checked by browser geometry and a screenshot. Test data from successful and aborted runs is cleaned up based on logged exact UUIDs and their staff audit targets.

The applications and their APIs are separate processes; PostgreSQL, Redis, Keycloak and the versioned database structure deliberately stay shared. The production vhost is prepared through `SUPPORT_HOST`/`SUPPORT_ORIGIN`; a public domain was not published.

## Addition of November 12, 2026: support and staff

- `pnpm check`: build of all apps including `@taleshelf/staff`, type check, ESLint and **190 unit tests in 26 files** passed. The final app images were additionally built in Docker.
- Format check of the entire repository passed.
- With isolated accounts, the targeted OIDC browser test `tests/e2e/support.spec.ts` checks staff SSO, CSRF, granting roles and revoking them immediately, rejected privilege escalation, private ticket boundaries, internal notes, competing revisions, assignees and watchers, profile/community/idea reports, moderation, anonymous ideas without a public account ID, idempotent votes, comments, contributor recognition, FAQ drafts/publication, roadmap and Markdown release notes. It also checks the actual support form and layouts at 1440 and 390 pixels.
- Screenshots of staff and support in light/dark were checked locally. The existing staff binding and the missing direct ticket access of the worker were verified read-only.
- The new migrations were applied in the existing stack without a reset; no migration is open any more. `tests/database/support.sql` passed with a rollback: the account export excludes internal notes and source keys, owner/audit permissions stay protected.
- The new interface was German at first. Watchers are a filterable personal queue; ticket e-mails and attachments were not delivered features at that time. There is no private direct message area so far. An additional draft for changing the account deletion was discarded; the account deletion rules stayed unchanged.

## Addition of November 11, 2026: selection, views, time capsules and blind ratings

"Watch tonight", private saved library views, theory time capsules and the voluntary blind rating setting were integrated into the existing stack. `pnpm check` in the Docker check image passed build, type check, ESLint and all **158 unit tests in 22 files**; `pnpm format:check` passed as well. The final web correction for language-independent daily selections was additionally built, type-checked and checked in the browser with German/English.

Both new migrations ran on the existing local database. In addition, all 33 migrations ran successfully on a specially created empty test database; only this test database was removed afterwards. The existing database checks for defaults, uniqueness, rating limits, restricted roles and cascades passed.

The new Chromium flow checks real OIDC sessions with two separate accounts, CSRF, private filter views with persistence after a reload, time budgets/exclusions, runtime filters, missing capsule texts in locked responses, immutable capsules, release only through the specific target episode, account separation, individual title/episode release in blind mode, both dialogs, the settings switch and the complete worker export including sealed texts and unwatched target episodes. Daily exclusions also persist when switching between German and English. Desktop, mobile, light and dark screenshots were checked visually; the 390 px home page has no horizontal overflow.

The complete browser run initially passed 27 of 29 scenarios. After several sign-ins, the friendship test hit HTTP 429 and then waited for a form on the error page; it now respects the reported Retry-After window. The review test still used `/api/me/export` and was switched to the existing worker export. The targeted rerun of these two scenarios together with the new watch tools scenario passed completely (**3/3**). The other scenarios were not repeated unnecessarily after their successful overall run.

The exactly recorded local test identities were cleaned up afterwards. The cleanup helper first removes comment threads on reviews of these test accounts, so that simultaneous author deletions do not collide with the review/comment foreign keys. Comments below reviews of other accounts stay subject to the existing placeholder rules. Existing user data and local sessions were kept; there was no database/volume reset.

## Addition of November 9, 2026: times and personal time zone

The existing account column `User.timezone` is used through validated settings and the person's own session; a migration is not necessary. The shared formatter considers the viewer's time zone for timestamps and preserves pure calendar dates. Five additional unit tests check valid IANA zones and aliases, invalid zones and fixed offsets, both daylight saving changes including repeated hours, the change of year across time zone boundaries, unchanged calendar dates, empty values and localized output in all five languages.

The targeted review/time zone build passed `pnpm check` with 99 unit tests. In the shared workspace, 110 unit tests, the API/web type check, ESLint and the complete format check passed too. For the local service, the most recently checked review state was extended; the community migration developed in parallel was not activated. Only API and web were updated.

The extended Chromium review flow passed completely: custom selection of Los Angeles with a browser in Berlin, persistence after a reload, taking over the device time zone, rejection of an invalid zone, switching between German/English and correct times of a published review and its comment. The existing review checks on lazy loading, threads, upvotes, scores and privacy passed along with it. Desktop and mobile screenshots were checked visually. The test uses its own output folder; initial local auth 429s caused by parallel test runs are handled with the real waiting window, without resetting limits or Redis. The exactly logged test profiles are removed afterwards.

## Addition: inline reviews, comments loaded on demand and upvotes

The extended review browser flow passed against a local version built in isolation: before expanding, neither additional review detail data nor comments are requested. "Read more" loads a long full text and exactly one top-level comment; replies stay closed at first. The test checks comment upvotes including taking them back, repeated upvotes without double counting, sign-in/CSRF and the ban on upvoting your own comments, switching the comment sorting, explicit loading with a cursor, replies directly in the overview and keeping the link to the review details. Desktop/mobile screenshots were checked visually; at 390 px there is no horizontal overflow.

The database integration checks the service queries for the comment ranking and several pages with different page sizes, the binding of cursors to sorting/thread, anonymous read access, blocked authors and unique votes. The review migrations up to `202611090008_comment_votes` ran successfully on the existing stack and on a separate empty test database; the test database and the exactly logged app test profiles were removed.

The isolated review state passed `pnpm check` including build, types, lint and 94 unit tests. During this work, the shared workspace was extended in parallel by a community area with further notification and milestone types; the overall build of this intermediate state could therefore not yet be checked throughout. For the review acceptance, the previous working state and only the review changes were combined. Temporary build/Compose files and screenshots are under the ignored local artifacts; the parallel community sources and their migration, which had not been released yet, were neither changed nor activated.

## Addition: custom review editor, threads and score sorting

The review checks add the public default with explicit private settings being kept, the shared score in the review editor and its immediate synchronization with the library, pure ratings without a tracking status, default sorting by upvotes and newest/oldest and highest/lowest scores. Score filters are additionally checked on the personal 5-star scale, including underlying 87 points shown as 4.5 stars.

The browser flow creates replies and replies to them across several levels, checks visible indentation, forbids parents from another review and keeps descendants visible after deleting or blocking an ancestor without returning its author or text. Unit tests also check 1,500 levels without a recursive server call and score limits on all five rating scales. In total, 92 unit tests pass.

The database integration checks the real review service queries with 25 isolated authors, upvotes, a private title and several pages; filters and sorting must apply before the pagination. It also checks that replies of others are kept when an author is deleted, including the removal of the author's text. Fixtures and metadata of these checks are removed specifically.

The final `pnpm check` and the format check passed. Four targeted Chromium checks passed against the updated stack: library dialogs, existing privacy, order of favorites and the extended review flow with threads, custom selection and score filters. New desktop/mobile screenshots were checked visually. Both new migrations also passed together with all previous migrations on a separate empty test database, which was removed afterwards.

## Addition of November 9, 2026: reviews and title network

Reviews are fully integrated into titles and profiles through the shared API. The targeted Chromium flow checks a real OIDC sign-in with three isolated test accounts, CSRF and roles, first draft, publication, direct and filtered access, spoiler protection including the headline, idempotent likes, rights on your own and other people's comments, safe plain text output of HTML, friendship instead of a mere follow, separate network groups, withdrawal through a private title/library/blocking, private reviews after removing a private library entry, deduplication of reports, moderation without republication through editing, and export and deletion. It passed against the existing local Docker stack.

The migration `202611090005_reviews` was carried out successfully both on the existing data and together with all previous migrations in a separate empty test database. The test database was then removed. Database checks confirm private review defaults, one review per person/title, the minimum length of published texts, unique likes, cascades for comments/likes/reports and the missing access of the worker role to reviews. The transactional lock was additionally checked with the actual app role.

The project check (`pnpm check`: generation, build, types, lint, tests) and `pnpm format:check` passed; 87 unit tests including eight new review tests are green. Desktop and mobile views were checked visually in dark/light, without horizontal overflow at 390 px. New screenshots are only in the ignored test artifacts. Repeated complete E2E runs get separate auth time windows; the production rate limits stay unchanged.

All 21 Chromium scenarios passed: 20 in the overall run and the callback security case in a targeted rerun after correcting its waiting point, which had been too tight. The 42 local app test profiles assigned to this work and remaining IdP fixtures were cleaned up based on exact subject IDs; existing user accounts, data and sessions were kept.

## Addition: search and discovery

`pnpm check` (build, type check, ESLint, 49 unit tests), `pnpm format:check` and the complete Chromium suite with 18 tests passed on the existing local Docker stack. Only API and web were rebuilt and updated. The search needs no database migration.

Five new browser tests check hover/keyboard navigation with Escape and list shortcuts, separate movie/show search pages and the shared search including people/members, keeping the URL and browser back, a real TMDB text search for "Reacher" with genre, runtime and country of origin, rejection of swapped ranges, loading more after an empty filtered page and the mobile filter sheet with a nested selection and drag gesture. Screenshots at 1440 and 390 pixels in light/dark were checked visually; there were no JavaScript errors and no horizontal overflow. The other tests still cover sign-in, registration, library drafts and the privacy access matrix.

The unit tests add filter limits, contradictory genres, combinations of the text filters, regional providers, show runtime with an episode fallback, compatible route changes and TMDB parameters. Discovery filters go to TMDB; additional filters of a text search are checked per candidate page against cached detail data. The text order therefore stays relevance, and no unchecked filtered total is shown. Empty intermediate pages allow loading more. Hiding your own titles refers to the results that are already loaded.

## Addition: dialogs, drafts and differentiated privacy

`pnpm check` and `pnpm format:check` passed with 43 unit tests. The complete Chromium suite passed with 13 tests; the access matrix was carried out successfully again after adding the protection rule for removing restricted entries. The E2E fixtures renew short-lived Keycloak admin tokens and separate request-heavy phases in time, so that the unchanged auth/API rate limits are kept.

Checked were statusless drafts through poster and title page, canceling without a library entry, deliberate saving and the optional quick mode; our own calendar with month/year selection, centered desktop dialogs, the mobile drag gesture, no horizontal overflow at 390 px, private title permission and light/dark display at 1440 px. Screenshots were created and checked visually; the theme start runs without browser JavaScript errors.

The access tests use two real OIDC test accounts and an anonymous visitor. They check separate section permissions, the profile shell for friends, missing access for mere followers and open requests, acceptance only by the recipient, public/friends/private titles, hidden notes, list covers and counters, redacted tracking fields, feed, statistics, withdrawal through blocking and removing private titles without a later publication on the person's own lists. New profiles were public at that time; the migration `202611080007_privacy_friends` does not open existing private profiles.

Migration and database integration passed on the existing stack. All seven migrations were additionally applied on an isolated empty PostgreSQL instance without published ports; only this temporary instance and its test network were removed afterwards. In the existing stack, only API and web were updated.

## Original evidence

The acceptance refers to the local Docker stack under http://localhost:4180.

| Check                                              | Result                                                                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Production build of all eight buildable workspaces | Successful                                                                                                                                       |
| Strict type check of all workspaces including UI   | Successful                                                                                                                                       |
| ESLint                                             | Successful                                                                                                                                       |
| Prettier                                           | Successful                                                                                                                                       |
| Unit tests                                         | 37 passed                                                                                                                                        |
| Chromium end-to-end                                | 3 complete flows passed                                                                                                                          |
| PostgreSQL integration                             | Private defaults, uniqueness, rating limits, metadata references, valid/invalid seasons, episode viewings, cascades and restricted roles checked |
| Fresh database                                     | Initialization and migration on an isolated empty PostgreSQL volume passed; test resources removed afterwards                                    |
| Repeatable migration                               | Existing stack migrated and started healthy again                                                                                                |
| Dependency audit                                   | pnpm audit --prod --audit-level low: no known vulnerabilities in the npm audit queried                                                           |
| Docker readiness                                   | Gateway, web, API, worker, Redis, app DB, identity DB and Keycloak healthy                                                                       |
| Production Compose                                 | TLS/SMTP overlay checked structurally with config --quiet                                                                                        |

The browser acceptance covers anonymous access blocks, invalid OIDC callbacks, desktop/mobile, search dialog and navigation; a real OIDC/PKCE sign-in, private provisioning, HttpOnly session, CSRF/origin blocks, role check, profile change, JSON export and sign-out; as well as registration, a verification mail actually sent by Keycloak to Mailpit, the confirmation link, then setting the password and provisioning. A central revocation of the Keycloak session also removes the app session through backchannel logout.

Desktop, mobile and sign-in screenshots were created from the real browser tests and checked visually. Test accounts in the IdP and the exactly assigned app test profiles were cleaned up afterwards.

After adjusting the registration fields, the current production build, ESLint for the changed files, Prettier and all 28 unit tests ran successfully. The targeted Chromium checks cover registration with and without the optional first name, confirmation in the same/a new tab and a separate browser, a lost transaction cookie, a repeated callback with an existing session, safe continuation without a session, rejection of unbound codes and a wrong state, and the existing OIDC/CSRF/sign-out and legacy profile flow. These cases passed in targeted runs. API and web were updated; IdP, databases and existing user accounts were kept.

## Limits of the evidence

At the original acceptance, no TMDB token had been configured yet. Adapter and data relationships were therefore first checked with controlled responses. The user then stored their own read access token locally; after a targeted update of API and worker, the real catalog endpoint returned HTTP 200, configured=true and 20 movies. The token is not part of the repository. The configuration/empty state is kept for new checkouts and CI.

No public production system was deployed. Real TLS/DNS, production SMTP, a restore from an offsite backup and container CVE scans are therefore not proven. The npm audit does not replace these checks. Before public use, operator/privacy notices, TMDB logo/license clarification, complete account deletion and the approval steps named in the roadmap are also required.

The GitHub Actions pipeline is set up in the private repository CPUCloudCode/Filmary and can additionally be started manually. On the first push, GitHub reported startup_failure before jobs were created; the service allowed no new attempt for this start. The published workflow was then checked with Actionlint without findings, and the official checkout revision was confirmed on GitHub. This does not yet prove a successful GitHub run. The quality checks listed above were carried out locally through the Docker toolchain.

## 0.14 · Book sources (November 23, 2026)

Locally against the Docker stack: `pnpm format:check` and `pnpm check` (build, type check, lint,
44 test files with 322 unit tests, including `tests/unit/book-sources.test.ts` for
merge priorities, cover hosts, old suggestions and the DNB, Google, Hardcover and NYT adapters)
passed. `scripts/test-books.mjs` passed **45 checks** as the API database role (new:
source snapshot, source priority over community values, moderation override with locked
fields, revision 1 for freshly approved books). `tests/e2e/books.spec.ts` and `tests/e2e/book-sources.spec.ts` passed with
`E2E_EXTERNAL_PROVIDERS=true` against the real Open Library and the DNB: draft → submission →
corrected approval, ISBN search, import of German edition data and source sync.
Hardcover (search, ISBN, characters, "Trending now", opening by click) and the NYT lists
were checked live with keys; Google Books only with adapter fixtures (no key). Another
browser test covers the book page: friends strip and list under privacy rules,
heart without the editor (creates a private entry), characters tab and the notice that
Taleshelf values only appear from five readers.

## 0.15 · Book shelf, reading goals, Hardcover (November 24, 2026)

`pnpm format:check` and `pnpm check` (44 test files, 327 unit tests, among them star/point conversion,
role badge, PKCE, goal/list/shelf inputs) passed; `scripts/test-books.mjs` still
45 checks. `tests/e2e/book-shelf.spec.ts` checks the books tab (status counters, goals with
progress from finished books, private list, grid view, nothing visible to strangers) and
the OAuth start (redirect to `hardcover.app/oauth2/authorize` with PKCE S256, redirect URI and
scopes; a forged return is rejected). All book E2E tests passed with
`E2E_EXTERNAL_PROVIDERS=true`.

Live against the operator's Hardcover account, read-only (mode "Import only", server token
instead of an OAuth token): profile and role (`appender` → badge "Hardcover librarian"), two
reading goals imported, library and list queries without errors (account without books; "Owned"
skipped). Not checked live: the consent on hardcover.app including the token exchange (needs
a real sign-in) and all write paths of the two-way sync, in order not to change the real
account.

## 0.16 · Edit page, review like a pull request, Hardcover badges (November 27, 2026)

`pnpm format:check` and `pnpm check` (44 test files, 331 unit tests; new: badge levels
reader/supporter/librarian/team, diff and preview of a change set with
source priority, requested priority and merged characters, older suggestion kinds
as a change set, required comment when reviewing) passed. `scripts/test-books.mjs` passed
**64 checks** as the API database role in the API container (new: a private draft does not change the catalog,
one change set per book and person, drafts invisible to moderation, no
review of your own suggestions, "Request changes" including the notification, a revision invalidates
old votes, one moderation vote is not enough, two publish, the notification
"published", statistics of the suggesting person). This showed that `CHANGES_REQUESTED`
did not fit into the status column; the migration `202611270002_book_contribution_status_width`
widens it to 20 characters.

Browser (`tests/e2e/book-sources.spec.ts`, `book-shelf.spec.ts`, `books.spec.ts`, all 7 passed,
the three with real sources with `E2E_EXTERNAL_PROVIDERS=true`): new book through draft → submission
→ two moderators approve → publish → notification; edit page with a
draft (official data unchanged), "My changes", preview, reload, submission,
"Request changes" with a comment on the edit page, submitting again, history with an
older version, admin approval and publishing. Settings → Connections were checked in
light and dark by screenshot (not connected and with a local
placeholder connection without a sync), as was the profile badge "Hardcover reader".

Correction to 0.15: The live check there treated the default role `appender` as a
librarian. According to the Hardcover API, every account has this role; it now results in
"Hardcover reader". Supporters are recognized through `me { pro }`.

## 0.17 · Translations, list fields, characters, your own covers (November 27, 2026)

`pnpm format:check` and `pnpm check` (44 test files, 334 unit tests; new: cover paths and
upload IDs in the suggestion, old translations with default values, `localizeBook`) passed.
`scripts/test-books.mjs` passed **69 checks** (new: another person's unpublished cover is
rejected, your own becomes public on publishing and is on the work, English translation
with subtitle and subjects). This showed that the check rules of `BookWork`/`BookEdition` only
allowed `https://` covers; the migration `202611270004_book_cover_upload_urls` additionally allows
`/api/books/covers/<uuid>`.

All 7 book E2E tests passed (`E2E_EXTERNAL_PROVIDERS=true`); new in the edit test:
awards and content warnings (suggestion "war") through the list dialog, cover upload with
cropping (anonymous 404, 200 for author and moderation, public after publishing),
a character with an inline spoiler in the dialog, an English translation with subtitle and character name,
after publishing a blurred spoiler on the book page that opens by click. The
dialog for suggesting a book uses the same building blocks. Screenshots (list dialog, details,
character cards, translations, book page) were checked; an overflow caused by the hidden
file field and "Changed" frames that were too wide in the translations tab were fixed in the process.

## 0.18 · Author pages, history, restoring, character images (November 28, 2026)

`pnpm format:check` and `pnpm check` (44 test files, 337 unit tests; new: name normalization,
author suggestions and restoring in the contract, character images only from allowed hosts,
a required reason for every review and for publishing, DNB non-sorting characters)
passed. `scripts/test-books.mjs` passed **86 checks** (new: history with
the publishing reason and reviews, only the latest change restorable,
restoring only by moderation, never reviewed by oneself, admin approval sets award,
original title and translation back and marks the change as reverted,
work-author link, author suggestion with biography and birth year, author history). The
run found two bugs, which are fixed: a circular import (the API did not start) and that
a restore counted itself as a later change when publishing.

All 7 book E2E tests passed (`E2E_EXTERNAL_PROVIDERS=true`), adapted to reasons when
approving/publishing and public default entries; new: a history tab with the
publishing reason and jumping through the author name to the author page with the work.
Checked by screenshot: author page with real Hardcover data (Patrick Rothfuss, read-only),
source search for more works, author edit dialog, history, list of editions with
"You're reading this edition", character dialog with an image field.

Addendum to 0.18 (author favorites, character roles): 340 unit tests passed (new: sorting by
role, community role when merging, author IDs in the order of favorites); all 7
book E2E tests passed (new: role in the character dialog, role on the book page, an author as a
favorite and the section "Favourite authors"). Found and fixed: an older check rule on
`FavoriteEntity` only allowed numeric IDs (migration `202611280003_favorite_author_ids`). The
Hardcover query for characters (`only_mentioned`, biography, order) was checked live.

## 0.19 · Book series, similar books, Hardcover first, DMCA page (November 29, 2026)

`pnpm format:check` and `pnpm check` passed (386 unit tests; new: a Hardcover series keeps the
most-read book per position, a book links its series and similar books, old snapshots without
`related`). `scripts/test-books.mjs` passed **86 checks**. All 7 book E2E tests passed
(`E2E_EXTERNAL_PROVIDERS=true`; the ISBN test now checks the source mark `.source-mark` instead
of the removed two-letter badge). Checked by screenshot with real Hardcover data
(read-only): the book page "Bodyguard – die Geisel" with "Volume 1 of 7 · Bodyguard", series bar and
similar books, series page with 7 main volumes and additional volumes that can be shown, author page
Chris Bradford with Hardcover works and series, `/copyright` including the footer link (without
`LEGAL_*` with an open notice about the missing contact).

"Statistics precomputation failed" after account deletions: the cause was the Redis cleanup of the
account deletion (`SCAN *<userId>*`), which also deleted the record of the waiting BullMQ job
`stats-<userId>`; the job then ran without data (`findUnique` with `id: undefined` →
`PrismaClientValidationError`). Reproduced with a write access under `/api/me` and immediate
deletion: after the fix (queue keys `bull:*` stay, the worker ignores jobs without a user ID),
no warning appears any more. E2E fixture books were removed afterwards.

Addendum to 0.19 (Hardcover focus in the search): 390 unit tests passed (new: Hardcover ranking
by relevance level and number of readers, ISBN of the German edition, filter for supplementary DNB/Open
Library results). All 7 book E2E tests passed (repeated once: the Keycloak admin token of the
fixture was not available right after the rebuild). Checked live: "Bodyguard Hostage" shows
"Hostage" first (with the German interface as "Bodyguard - die Geisel" including DNB), English searches
do not ask the DNB; "Harry Potter" no longer shows coloring sets, puzzles or announcements.
Hardcover returns the German edition through an alias in the same query (Hostage → 9783641150877).
By screenshot: search page without Google Books and without configuration notes, DNB with its logo.
Note: DNB texts arrive decomposed (u + U+0308) and are now stored as NFC; existing
data contained no decomposed titles.

Addendum to 0.19 (editions, suggestions in support, character languages): `scripts/test-books.mjs`
passed **93 checks** (new: a ticket per submitted suggestion with the status "waiting" after
requested changes and "resolved" after publication, history entries, a person's own
restore approved as an admin, still not as a moderator). All 7 book E2E tests
passed. Checked live: "Ransom" extended its editions in the background from 2 to 4 (English,
German, Dutch, French); the open suggestion appeared as ticket
REL-223 through the migration. By screenshot: staff ticket with reason, both character images and the link
to the review page, review view with image preview, character dialog with language tabs, the strip
"Similar books" with arrows. Found and fixed: the cover endpoint sent
`Cross-Origin-Resource-Policy: same-origin`, so the staff panel (different origin, same site)
could not load images – now `same-site`. Operation: rebuilding three Next.js apps in parallel
made the Docker engine hang; after restarting Docker Desktop, Keycloak held dead
database connections (admin token 500) and needed a restart of its own.
