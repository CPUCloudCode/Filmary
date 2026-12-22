# Support and staff

Support and staff run as independent applications on their own origin: locally `http://localhost:4185`, later for example `https://support.taleshelf.app`. The main app stays at `http://localhost:4180` or its own public host.

| Area                  | Own process/container                             | Entry point on the support host                                                                                             |
| --------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Public support        | `apps/support` / `support:3002`                   | `/`, `/tickets`, `/tickets/new`, `/ideas`, `/ideas/new`, `/report`, `/roadmap`, `/changelog`                                |
| Staff panel           | `apps/staff` / `staff:3001`                       | `/staff`, `/staff/tickets`, `/staff/reports`, `/staff/ideas`, `/staff/roadmap`, `/staff/faq`, `/staff/team`, `/staff/audit` |
| Support API/BFF       | `support-api:4001`, entry point `support-main.ts` | `/api`                                                                                                                      |
| Local support ingress | `support-gateway`                                 | Port 4185                                                                                                                   |

The support BFF only starts authentication and support modules. It offers no library or catalog management. The main API no longer offers staff or ticket management; a small read bridge there still provides the public roadmap/FAQ and privacy-checked profile badges. Community and review reports are connected to support tickets through the existing database triggers.

`packages/portal` contains the shared components.

## Interface

Support and staff share design tokens, font, logo and accent colors with the main app. Public support has a fixed navigation bar (help, my requests, ideas, roadmap, news), a menu for small screens and a footer with a version notice. The staff panel uses a sidebar with areas per permission and counters for open tickets, reports and ideas under review (also at zero, then subdued); on narrow screens it opens as a drawer. Every area has its own URL; earlier links with `?area=`, `?ticket=` or `?idea=` are redirected.

The user menu shows profile, team roles, own requests and ideas, links to the main app, the appearance (light, dark, system) and the current version. The appearance is set from local storage before the first render; the accent color follows the Taleshelf profile. Avatars are loaded from the main app: people in support replies carry `avatarUrl`, the Content Security Policy allows the origin of the main app, and the image endpoint `/api/users/:id/images/…` sends `Cross-Origin-Resource-Policy: same-site` so that the support host (same site, different origin) may embed the images.

Support and staff can be used in German and English. The language follows the main app's shared cookie `taleshelf_locale`, otherwise the browser; French, Spanish and Italian fall back to English. It is switched in the user menu, with the language switch in the header (support and staff) or in the mobile menu, without a reload. The texts are written in the code gettext-style: the German text is the key, `packages/portal/src/i18n-en.ts` contains the English texts, and `tests/unit/portal-i18n.test.ts` reports missing translations and placeholders. API error messages are translated if an entry exists, otherwise phrased generally by HTTP status. Content written by members and the team (tickets, ideas, FAQ, roadmap, release notes) stays in its original language.

Links within the same application navigate on the client; links to the other application or the main app are resolved absolutely (`/support/...`, `/staff/...`, otherwise main app). The support and staff apps import no source code from `apps/web`. Separate Docker build targets only build the apps and packages that are needed. Neither support nor staff has direct database access or IdP admin access in the browser.

PostgreSQL, Redis, Keycloak and the versioned database structure remain shared infrastructure. Changes to the data model are therefore still migrated in coordination. This separation allows independent builds, restarts and maintenance of the applications without duplicating accounts or tickets. It corresponds to the independent support frontend of the Involink reference, which was only read, and adds a separate support BFF here.

## Identity and permissions

Both BFFs use the same Keycloak realm with Authorization Code, PKCE, HttpOnly sessions, origin and CSRF checks. Support uses its own confidential client `taleshelf-support`, exact callback/logout addresses and its own session secrets. Its cookie is called `taleshelf_support_session` locally and `__Host-taleshelf_support` over HTTPS; the main app uses its own (`taleshelf_session`, `__Host-taleshelf`). Sessions are bound to their OIDC client, so a copied Taleshelf session is rejected in support. Existing Taleshelf sessions stay valid. Keycloak SSO allows switching without entering the password again; accounts are recognized by issuer and subject.

The entry point is `http://localhost:4185/staff`. Old Taleshelf links under `/support/...` and `/staff` redirect to the configured support origin. Links from the portal to profiles, posts and reviews lead to the main app.

The operator assigns the owner once, using the verified issuer and the immutable Keycloak ID. The singleton record binds the permission to the internal user ID and protects it when names change. The app can read the assignment. Changes require database administration access. [Setting up the staff owner](OPERATIONS.md#setting-up-the-staff-owner)

| Role             | Powers                                                |
| ---------------- | ----------------------------------------------------- |
| Owner / admin    | All staff areas, team roles, audit                    |
| Developer        | Support tickets, ideas, roadmap                       |
| Support          | Support tickets, ideas                                |
| Moderator        | All content and profile reports, community moderation |
| Community Expert | Global community moderation and community reports     |
| Editor           | FAQ, ideas, roadmap                                   |

Roles can be combined. Admins assign the specialist roles; the owner additionally manages Taleshelf admins. After a search by handle, the account found is confirmed and the assignment is bound to its internal ID. App permissions are determined per request. Staff rights require a successful Keycloak check within the last ten minutes. For role changes, suspensions, lifting them and profile resets, production support requests a fresh OTP confirmation. The team list shows existing Keycloak roles `admin` and `moderator` with their own label, as of the last successful sign-in or session check.

## Tickets and reports

Tickets have a consecutive `REL-` number, category, priority, status, one assignee, any number of watchers, replies and internal notes. Responsible staff members see the change history. Users only see their own requests and public replies; internal notes, history and watchers are filtered out on the server. A reply from the requester reopens a waiting or resolved ticket. Closed tickets accept no new replies.

Assigning and watching grant no access rights. Optimistic revisions prevent accidental overwriting of concurrent ticket and idea changes. Role changes and editorial/moderation actions write a separate audit log. The app database role cannot change or delete audit and ticket events.

Community and review reports are taken over from the established report endpoints by database triggers. Decisions in the previous queues update the staff tickets. Decisions in the staff panel close the associated existing reports and hide the content if necessary. Community Experts get no access to private support tickets, profile reports or review reports. Profile reports and reports on idea comments join the same queue. An account report does not delete an account; the decision is documented. A private direct message area does not exist so far; accordingly there are no invented DM report targets.

The queues are paginated and can be filtered by status (default: active), priority, title/number, assignment and watching. The panel regularly refreshes open ticket views. The ticket view shows status, priority, assignee and watchers in a sidebar; messages and changes appear in one shared timeline. Replies can set the ticket to "Waiting for reply" directly. Assignees and watchers are chosen through a searchable person picker (name or @username, arrow keys and Enter).

Tickets and reports can also be viewed as a board (list/board switch, remembered per list). `GET /api/staff/board` returns one column per status; done columns show the last 14 days. "All items" is a read view of all tickets in your own areas. On "My board" (tickets assigned to you), cards are moved by drag and drop or with "Move to …" (keyboard); this changes the status through the same versioned ticket update as in the ticket view. Reports are not resolved or closed on the board but through the documented decision; tickets for running book proposals are locked (`locked`).

Tickets for book proposals mirror the state of the review in Taleshelf, and their status cannot be changed in the panel; "Take over" only sets the assignee there. If the proposal is deleted (withdrawn or removed with the account), a database trigger closes the ticket with a history entry (migration `202612170002_support_orphan_proposals`, existing cases are caught up); after that, the status is free again. If the requester has deleted their account, the ticket shows "Deleted account", replies are disabled and internal notes remain possible.

Watchers can be set for oneself and for other team members with ticket access. Every change appears in the history. Whoever is assigned automatically watches the ticket. Requesters can switch on an e-mail for public replies per ticket. The message contains a general notice and the link to their own requests. Delivery checks the confirmed address and the setting again.

**Attachments** (since December 17, 2026, migration `202612240001_support_attachments`): new requests,
replies and internal notes accept up to five files, through selection, drag and drop or a pasted
screenshot. PNG, JPEG, WebP, PDF and plain UTF-8 text (such as logs) are allowed, up to 5 MB each and
at most 30 per ticket. The API checks the type by content, not by extension, and cleans up file names;
the extension always follows the detected type (CSV becomes `.txt` so that spreadsheet programs do not
execute formulas). SVG, HTML and other active formats are not allowed. PDFs with active content are
rejected: the API searches the object structure and all Flate-compressed streams (including object
streams, with resolved `#xx` escapes) for JavaScript, launch actions, embedded files, XFA/submit forms
and jumps to other documents; encrypted PDFs and streams with other filters count as not checkable. This
is a structural check like `pdfid`, not a virus scanner. Files are stored in the support database
(`SupportAttachment`, only for the role `taleshelf_support`) and are uploaded as soon as they are selected;
uploads that are not sent disappear after 24 hours. Only people with access to the ticket may fetch them,
files of internal notes only the team. They are served with `nosniff`, a sandbox CSP and without caching;
images appear as a preview, other files as a download. Attachments follow the retention period of their
ticket; the data export lists the own attachments without their content.

### Reporting

Profiles, community posts and comments, reviews and review comments (in the main app) as well as ideas and idea comments (in support) can be reported. There are no private direct messages. All places use the same reasons to tap (`reportReasons` in `packages/contracts/src/support.ts`): spam, harassment, hate, unmarked spoiler, inappropriate content, fake profile (profiles only) and "Something else" (which then requires a description). The German reason plus optional details are stored, so moderation reads the same information regardless of the interface language. Profiles are reported directly in the profile menu of the main app; the main API offers `POST /api/support/reports/users/:username` for this. Reporting the same profile again as the same person reopens the existing report with the new reason.

Reports from communities and reviews get readable titles (stored in German, for example "Meldung: Community-Beitrag"). Moderation sees further reports on the same content. When a report is closed, the main app and the staff panel write the same public feedback to the reporting people. Internal justifications stay in the audit and in the ticket history. Community Experts can impose timeouts from community reports and lift their own community timeouts. The global sanction history is reserved for moderation and admins.

### Presence in the staff panel

An open staff panel sends a heartbeat (`PUT /api/staff/presence`) every 15 seconds as well as on navigation, tab changes and typing, with area, open ticket/idea, typing and away state. The entries are stored in Redis and expire 45 seconds after the last heartbeat; closing the tab removes the entry immediately. In the header, on the overview, in the ticket list and in the ticket, the panel shows who is currently there and who is writing a reply. If several people work on the same ticket, it refreshes every 5 seconds. Only people who may open a ticket themselves see positions in it; people without a staff role get no access.

## Public ideas and recognition

Suggestions become public immediately. Signed-in users can vote once per idea and change or withdraw their vote; own ideas are excluded. Comments are public and can be deleted or reported. Responsible staff sets the state "Under review", "Adopted", "In development", "Published" or "Not planned" and can leave a public answer. The idea page shows this path as progress and lists published roadmap entries that are connected to the idea.

The idea list (`GET /api/support/ideas`) sorts by score, recency or number of comments, filters by state, search term and own ideas (`mine=1`, signed in only) and returns the number per state. Similar ideas are shown while submitting. In the staff panel, an idea can be turned into an unpublished roadmap draft with one click. While classifying, the panel shows the stored state ("Current") next to the selection that has not been saved yet.

**Ideas and roadmap** are deliberately separate: ideas belong to the community, the roadmap is maintained by the team. Ideas "Under review" with at least `IDEA_CANDIDATE_SCORE` (5) points count as **roadmap candidates**: the panel shows them on the overview, as a filter (`?candidates=1`) and as a label on the card. An idea only gets onto the roadmap through a deliberate team action ("Create roadmap draft"), unpublished at first. The team creates its own plans directly as a roadmap entry without an idea. As long as a connected entry is published, the state of the idea follows the entry (review → adopted, development → in development, published → published; noted in the audit as a consequence of the roadmap). The public roadmap marks such entries with "From the community" and the score of the idea.

"Publish without my name" hides the author profile and account ID in all public idea responses. The account assignment stays stored internally to prevent abuse. The choice cannot be changed after publication. Comments always show their author; the interface points this out before sending.

The first acceptance sets `acceptedAt` once. Accepted public ideas count towards the profile status **Co-creator**. An expandable counter links the contributions and their current states. Moving an idea later does not take this recognition away. Anonymous ideas are neither counted nor linked in the profile, so that anonymity is preserved. Profiles and recognition respect the existing profile permissions.

## FAQ, roadmap and versions

Editors and admins manage the FAQ with category, answer, translations and publication status. Categories are a catalog of their own (`SupportFaqCategory`, "Categories" on the FAQ page): German name, optional names in English, French, Spanish and Italian, own order. In the editor, the category is chosen from a dropdown; a category with questions cannot be deleted. The support page filters by category. Every question can have translations into these languages (`SupportFaqTranslation`). German remains the source text: every translation remembers a hash of the German text it was written for; if the German text changes, the translation counts as outdated (label in list and editor, filter "Translation outdated") until it is adjusted or confirmed as current. `GET /api/support/faqs?locale=` returns questions and categories in the requested language and falls back to German without a translation (then with the notice "In German"); the support page uses the Taleshelf language from the shared cookie for this. The answer is written in a rich text editor (bold, italic, code, subheadings, lists, links); what is stored is still restricted Markdown, which the support page renders safely. "Change order" sets the order: questions by drag and drop within their category, categories and questions alternatively with arrow buttons; `PUT /api/staff/faqs/order` saves everything in one step. New questions are placed at the end of their category. Editors, developers and admins manage roadmap entries with status, publication and an optional idea link on a board per state; cards are dragged between and within the columns (`PUT /api/staff/roadmap/order`), the connected idea is chosen by search. Both kinds of reordering appear in the audit log. The previous future plans were taken over as editable records. Product areas that have already been delivered stay in the code as an editorial feature overview.

The version display uses `APP_VERSION` in `packages/contracts/src/support.ts`. Release notes are versioned Markdown files under `docs/releases/<SemVer>.md`, shipped with the API build and loaded through `GET /api/releases`. The UI renders Markdown as safe React elements. The version appears in the footer, in the user menu, in the staff sidebar and under `/changelog` with navigation by version.

For a release: check the actual scope, write a new Markdown file with the date and the new/changed/fixed features, raise `APP_VERSION` and build the affected apps. Version release notes and Git changes together. Database content such as FAQ and roadmap can be maintained independently of the app release.

The dynamic roadmap of the main app and the support portal comes from `RoadmapItem` in the respective app database. `GET /api/support/roadmap` only returns published entries. New databases receive the nine original entries through `202611120003_support_staff`; `202612260003_roadmap_refresh` updates the delivered features and adds open plans (publication of the native apps, push, offline reading and extended episode recaps). Both migrations also run during production installation. The update specifically targets the original editorial texts, leaves drafts, rejected and individually edited texts as well as linked community ideas in place and only creates the new plans if their title is missing. Manual changes and additional cards in the local staff panel are local data only. In running production operation, the team maintains its roadmap there through the staff panel. General editorial starting content for a future release is already versioned during development through a new data migration. The static "Available" overview of the main app is maintained independently in the web code. If all dynamic cards have been withdrawn or deleted, the board shows the notice "The roadmap is being prepared."

### Deleting other people's entries

You delete your own FAQ entries, categories and roadmap entries directly (after a confirmation), and admins can do so for every entry. Whoever wants to delete something created by someone else files a deletion request with a reason (`POST /api/staff/deletions`). It is approved by an admin, by the person who created the entry, or by two other team members with the same permission; the requester's own vote never counts (`deletionOutcome` in `packages/contracts/src/support.ts`). Likewise, an admin, the creator or two votes against end the request as rejected. Whoever filed the request can withdraw it. Open requests appear above the FAQ or roadmap list, on the entry as a deletion request with its vote count (1/2) and on the overview; requests, votes and decisions are in the audit log, and requests themselves cannot be deleted. There is at most one open request per entry. `createdById` columns store who created something; older entries were filled in from the audit log, and entries without a known person count as someone else's.

## Audit log

Under `/staff/audit`, admins see all role changes, moderation decisions, sanctions and editorial changes (FAQ, roadmap, ideas). The default view phrases every entry as a sentence ("Ana edited the question "…"") with a link to the affected ticket, idea, account or entry, the changed fields (before/after) and the triggering ticket. Colors and small symbols on the profile picture show the kind of action: created green, changed yellow, votes and reversals blue, roles purple, timeouts orange, deletions and suspensions red. Details are collapsed below the sentence, entries are grouped by day. Hovering over (or tapping) the name of the acting person shows a card with profile picture, username, current team roles in their role colors, a link to the Taleshelf profile and "Copy name". The developer view shows all details and additionally the stored raw data as JSON. `GET /api/staff/audit?area=` filters by area on the server (team, tickets, moderation, accounts, ideas, FAQ, roadmap); labels and links are resolved on reading, the log itself stays immutable.

## Operation and checks

```powershell
pnpm install --frozen-lockfile
pnpm env:init
node --env-file=.env scripts/configure-support-identity.mjs
pnpm format:check
pnpm check
docker compose build api web support-api support staff
docker compose up -d --no-deps --wait api web support-api support staff support-gateway
docker compose restart gateway
pnpm exec playwright test tests/e2e/support.spec.ts
```

When the service is added for the first time, Caddy has to load its new route (`docker compose restart gateway`); a rebuild is not necessary for the mounted Caddyfile. Keycloak, Redis, databases and volumes are not reset in the process.

For pure support maintenance, `docker compose build support-api support staff` followed by `docker compose up -d --no-deps --wait support-api support staff` is enough. The main app and its API are neither built nor restarted. For the public domain, set `SUPPORT_HOST=support.taleshelf.app` and `SUPPORT_ORIGIN=https://support.taleshelf.app`, point DNS to the gateway and configure the support client with exactly these URLs. The production Caddyfile has its own TLS vhost for this. The local port 4185 avoids the PostgreSQL/Redis ports 4183/4184 reserved for host development.

For existing environments, `pnpm env:init` only adds missing support settings and independent random secrets. Existing secrets stay unchanged. Test identities are additionally logged under `.local/support-e2e-subjects.json`, so targeted cleanup remains possible even after an aborted test run.

The private account export contains own tickets, public replies, own ideas, votes and comments. Internal notes and internal source keys are excluded. `tests/database/support.sql` checks these boundaries and the restricted table rights with a subsequent rollback.

Reasons for a suspension are shown after sign-in through a short-lived HttpOnly permission. If a contact address is configured, there is a direct link to appeal by e-mail. The panel only loads external images in book proposals after the reviewing person has allowed it.

### Retention

| Data                                                                                                | Period                                                                                       |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Resolved or closed tickets and reports including replies, history, watchers and pending reply mails | 180 days since the last change                                                               |
| Internal ticket notes of resolved or closed items                                                   | 90 days since the last change of the item                                                    |
| Private support tickets of a deleted account                                                        | 30 days from detachment from the account, unless the period for a resolved item ends earlier |
| Staff audit                                                                                         | 365 days from the entry                                                                      |

Open tickets and reports are kept for processing. When an account is deleted, open reports stay in the moderation queue, regardless of the shorter period for private support tickets. The account assignment is dropped on deletion. Free text can contain personal details until the respective cleanup. Private tickets that were already detached receive a 30-day transition period during the migration, as long as the period for completed items is still running.

The worker cleans up at startup and then hourly in limited transactions. It only gets counts back. Support and the main API cannot call the deletion function. The audit history is immutable until its retention ends. The check `tests/database/support-retention.sql` creates its own cases, checks permissions and periods and rolls the run back. After a restore, check on an isolated copy and, once approved, start the worker on the restored instance so that due entries are cleaned up again.
