# Books

As of November 23, 2026 (0.14: several sources, drafts, characters and series), with later additions.
Books are a context of their own with their own API and their own interface under `/books`. The existing
movie/TV contracts receive no new media types.

## Sources architecture (0.14)

For many editions (German ones in particular), Open Library alone provides too little: often neither
description nor cover, sometimes wrong subjects. Taleshelf therefore connects several **free**
sources and builds its own permanent catalog from them:

```text
Search/import/sync ─────► BookSources (apps/api/src/books/sources.ts)
                            │  per source: adapter (packages/metadata), Redis rate + daily budget,
                            │  permanent response cache (BookProviderCache), errors → status instead of abort
                            ▼
                     normalized BookSourceRecords (packages/contracts/src/book-sources.ts)
                            ▼
BookIngestService ──────► BookSource snapshots per work/edition (with expiry if the license requires it)
                            ▼
              mergeWork / mergeEdition: field priorities + approved localFields
                            ▼
     materialized columns in BookWork/BookEdition + fieldSources (origin per field)
```

| Source                            | Key                    | Provides                                                                                             | Storage                                                    |
| --------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Open Library                      | none                   | Work identity, authors, cover IDs, editions                                                          | permanent (data CC0)                                       |
| German National Library DNB (SRU) | none (`DNB_ENABLED`)   | German editions: title, pages, publisher, format, series/volume, GND subjects                        | permanent (CC0 1.0)                                        |
| Hardcover (GraphQL)               | `HARDCOVER_API_TOKEN`  | Descriptions, series + position, character names (with spoiler flag), genres, covers, "Trending now" | permanent (catalog data without reservation, no user data) |
| Google Books                      | `GOOGLE_BOOKS_API_KEY` | Descriptions in the edition's language, pages, covers                                                | only 30 days (Google APIs Terms), then emptied             |
| New York Times Books              | `NYT_BOOKS_API_KEY`    | weekly bestseller lists                                                                              | cache only (fresh for 12 h, 7 days as a fallback)          |

Without a key, a source is off; `GET /api/books/providers` names the missing variable. Without a key,
Google Books is practically unusable (shared quota 0) and is therefore not asked at all.

**The same flow as for movies:** Search results, "Trending now" and bestsellers link directly to
`/books/open/<source>/<id>` (or `/books/open/isbn/<isbn>`). If Taleshelf knows the book, it goes straight
to the book page; otherwise the book is stored once from the sources (including an ISBN query to the
remaining sources) and served only from the database afterwards, also without signing in, like movie pages.
New imports are limited to 60 per hour and visitor, in addition to the global API limit.
If a book is older than 30 days when opened, Taleshelf syncs it with the sources in the background after
serving it (at most once a day per book, locked across instances through Redis).
Reading status, rating, review and suggestions work on every book page.

**Priority:** Source data takes priority. Approved community values fill what no source provides
(such as description, subtitle, series) and stay stored with every sync. For source data that is
demonstrably wrong, moderation can approve a suggestion "with priority over the sources":
the fields end up in `lockedFields` and then also win against later syncs
(including deliberately emptied values). Characters are merged: source characters stay, the
community adds missing characters and empty descriptions; a spoiler flag from one
side is enough. **Translations** (`translations`, per UI language) are maintained by the
community only; the book page first shows an edition in the UI language, then the translation, then
the source description. Corrections approved before 0.14 were locked during the migration because
they had priority back then.

**Field priorities** (the first source with a value wins; Hardcover is the main source):

- Work: title, subtitle, description, authors, series and characters first Hardcover, then
  Open Library (or DNB for series); subjects Hardcover → DNB (GND) → Open Library;
  first publication = earliest known year (DNB translation years do not count).
- Edition: title, language, publisher, pages, format first DNB, then Hardcover and Open Library;
  description Google → Hardcover. The book page shows the description with "Source: …" each time.
- Cover: locked/community cover URL or Hardcover cover → Open Library cover ID → Google.
  Cover URLs are only allowed from known CDNs over HTTPS (`bookCoverHosts`), also in suggestions.
- Search "All sources": Hardcover results first, then Open Library, DNB, Google.

**Identity:** An import is assigned to an existing work through (1) a known
source link, (2) the source's work ID (Open Library work, Hardcover book), (3) the
Open Library ID or (4) a known ISBN. Otherwise a new work is created. An ISBN that belongs to an
edition of another work is never moved; a source link stays with its work.
The import never merges across works. Since December 17, 2026, unambiguous duplicates (same title including
subtitle, the same authors, at most one Open Library work, matching year and matching volume) are
merged by a run every six hours with the checks of the manual merge;
everything with a conflict stays for admins under "Possible duplicates"
(see [roadmap](ROADMAP.md)).

**Revisions:** Rematerialization only raises the revision if a visible value
changes (jsonb-stable comparison). Open suggestions thus stay valid during pure syncs.

**Expiry required by licenses:** Google snapshots have an `expiresAt` (30 days). Every hour,
at most 200 expired snapshots are emptied (the link stays for a later sync) and
the affected works are recalculated. Works imported up to 0.13 without a snapshot keep using their
`providerData` as the Open Library source.

**Extension point (such as ISBNdb):** A new provider needs an adapter in
`packages/metadata` (functions `isbn`, `record`, optionally `search`, output `BookSourceRecord`),
an entry in `bookProviders`, `BOOK_LIMITS`, `BOOK_STORAGE`, the field priorities and the
CHECK constraint of `BookSource.provider`. ISBNdb (from $14.99/month) and API.market are
deliberately **not** built in as long as it is not economically viable; the path is prepared.

## Reading library, book lists and reading goals (0.15)

The profile tab "Books" and `/books/library` use the same library interface as movies
and shows (`BookShelf`): search, status navigation with counters, favorites, your own book lists,
sorting (last changed, title, rating, pages read, start, end, added),
maximum page count, table or grid, grouped by status. Others only see what profile,
library section and entry allow; never notes.

- **Book lists** (`BookList`, `BookListItem`) are a context of their own next to movie/TV lists:
  name, description, visibility (starts private), optionally a numbered ranking, up to 100 lists
  and 1,000 books per list. The strictest permission of profile, section "Lists" and list applies.
  On every book page, "Add to list" adds or removes the book.
- **Reading goals** (`BookGoal`): books or pages within a period. Progress is always calculated from
  completed entries with an end date in the period (pages: total pages), never set by
  hand. The card also shows the plan line (an even pace up to today). Others only see
  goals they may see, and only progress from entries they may see.

## Hardcover account connection (0.15)

Under Settings → Connections, readers connect their own Hardcover account through OAuth
(confidential client with PKCE S256, `state` bound to the signed-in Taleshelf account,
issuer check `https://api.hardcover.app`). Access and refresh tokens are stored AES-256-GCM-
encrypted (key `SESSION_ENCRYPTION_KEY`) in `HardcoverConnection`; "Disconnect" revokes
them at Hardcover and deletes them. A Hardcover account can only be connected to one Taleshelf account.
Requested scopes: `read:me:content`, `read:me:roles`, `read:library`, `read:catalog:data`,
`write:library`, `write:reviews`, `read:lists`, `write:lists`, `read:goals`, `write:goals`,
`read:social`, `write:social`, `offline_access`.

| Setting                                | Effect                                                                                                                                                                                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sync: off / import only / both ways    | Off keeps the connection without a sync. Import: Hardcover → Taleshelf. Two-way: additionally Taleshelf → Hardcover. Since 0.22, the directions can be chosen independently (see [Hardcover sync](HARDCOVER_SYNC.md)).                                                                                  |
| Timing: automatic / manual only        | Automatic at the chosen interval of 1, 3, 6, 12 or 24 hours (default 6; API process, up to 5 due accounts every 10 minutes, locked across instances); manually at most every 2 minutes.                                                                                                                 |
| Reviews, lists, reading goals, follows | can be switched off individually; library, status, rating, progress and reading dates always run.                                                                                                                                                                                                       |
| Hardcover badge                        | Every connected account: "Hardcover reader"; supporter subscription (`pro`): "Hardcover supporter"; every role except the default roles `""`/`appender` (such as `librarian`, `editor`, `book_mapper`): "Hardcover librarian"; `hardcover_admin`: "Hardcover team". On by default, can be switched off. |

**Mapping:** Status Want to Read/Currently Reading/Read/Paused/Did Not Finish ↔ Planned/Reading/Read/Paused/Dropped
("Ignored" is skipped, "Rereading" becomes Currently
Reading). Rating 0.5–5 stars ↔ 1–100 (×20, rounded back to half stars). Progress and
reading dates through the latest Hardcover read; rereads through `read_count`. The edition is
matched by ISBN. Books that Taleshelf does not know yet are stored from the Hardcover book data
that comes along (no additional catalog queries).

**Conflicts:** For each entry, Taleshelf remembers the time of the last sync
(`hardcoverSyncedAt` = `updatedAt` after the sync, through SQL without `@updatedAt`). Whatever was
edited after that has changed; if both sides changed, the newer change wins.
Deletions of library entries, reviews, lists and goals are **not** transferred.
List entries and follows are compared with the state of the last sync
(`hardcoverSnapshot`, `followSnapshot`), so that additions and removals on both sides
are applied. Hardcover's automatic list "Owned" is skipped.

**Privacy:** New books take over the visibility they have on Hardcover (public, followers →
friends, private); profile and library settings still cap it. If Hardcover does not answer or
the account is restricted, they start private. Existing entries keep their visibility. Imported
lists and reviews start private in Taleshelf; imported reviews are drafts. Only published reviews with public profile, library, entry and review permission go to Hardcover. New entries are transferred with the Taleshelf visibility (public/friends/private → Public/Followers/Private). Private notes never leave Taleshelf. Follows are only mirrored between people
who have both connected Hardcover and have not switched off follows; blocks prevent them. Taleshelf does not import the status,
reviews or libraries of other Hardcover users (Hardcover
API terms). The account export contains lists, goals and the connection without tokens.

**Limits of a run:** read up to 2,000 library entries, write 100 changed entries,
50 lists with 500 books each, 50 goals, 1,000 follows; requests at intervals of 1.1 s and at most
400 per run (Hardcover: 60/min). Whatever is left follows in the next run (`PARTIAL`).

| Method / path                                                                            | Purpose                                                                |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `GET /books/hardcover`                                                                   | Connection status, settings, last sync.                                |
| `GET /books/hardcover/connect`                                                           | Starts OAuth and redirects to Hardcover.                               |
| `GET /books/hardcover/callback`                                                          | Redirect target; leads to `/settings?section=connections&hardcover=…`. |
| `PUT /books/hardcover`                                                                   | Save settings.                                                         |
| `POST /books/hardcover/sync`                                                             | Start a manual sync in the background (202).                           |
| `DELETE /books/hardcover`                                                                | Disconnect, revoke tokens; Taleshelf data stays.                       |
| `GET/POST /books/lists`, `GET/PUT/DELETE /books/lists/:id`                               | Your own book lists.                                                   |
| `PUT/DELETE /books/lists/:id/books/:bookId`                                              | Put a book on a list or remove it.                                     |
| `GET /books/users/:handle/lists`, `GET /books/:id/lists`                                 | A person's visible lists; your own lists with "contains this book".    |
| `GET/POST /books/goals`, `PUT/DELETE /books/goals/:id`, `GET /books/users/:handle/goals` | Reading goals.                                                         |
| `GET /books/library/facets`, `GET /books/users/:handle/library/facets`                   | Counters per status and favorites.                                     |
| `GET /books/library/index`, `POST /books/library/bulk`, `PUT /books/:id/favorite`        | Compact library index, mark several books, heart without a status.     |

## Edit page and review (0.16)

**Editing:** "Suggest a correction" opens `/books/<id>/edit` instead of a dialog. Tabs:
General (title, subtitle, authors, year, series/volume, description), Details
(original title, original language, audience, subjects, content warnings, awards, cover),
Characters, Translations, Editions (change existing ones, add new ones with an ISBN), "My
changes" (before/after per field) and Preview (the book page as it would look after
publishing, changes marked). Every field shows its origin and can be
reset individually. If a source provides the field, a community value only counts as a gap filler,
unless the person explicitly requests priority ("The source is wrong"); preview and diff
show this as "Source takes priority" or "Priority requested".

**Change set:** Everything ends up in one `EDIT_BOOK` suggestion per book and person
(`work` as a partial patch, `editions[]`, `newEditions[]`, `override[]`, `reason`). "Save
draft" officially changes nothing; the page loads the draft on the next visit. Diff and
preview are calculated against the current catalog (`web/src/lib/book-changes.ts`), which is why
`EDIT_BOOK` checks no `baseRevision`; background updates do not invalidate drafts.
Older kinds (`EDIT_WORK`, `EDIT_EDITION`, `ADD_EDITION`) are read as a change set for diff and
preview; new books (`CREATE`) show the submitted fields.

**Review like a pull request:** Submitted suggestions have a page of their own under
`/books/proposals/<id>`: changes (diff), preview, history, who is suggesting (member since,
suggestions total/accepted/rejected, book and movie reviews, community posts,
library entries) and the approval state. Moderation and admins approve, ask for
changes or reject (the latter two with a comment that the person sees). Rule
(`BOOK_PROPOSAL_RULE`): **two approvals from moderation/admins or one admin approval**;
rejections need the same weight. "Request changes" immediately returns the suggestion as
`CHANGES_REQUESTED`. If the person edits a submitted suggestion, its
revision goes up and all previous votes no longer count (they stay in the history as "Older
version"). Your own suggestions are always reviewed by others (exception for admins since 0.19, see below). Once there are enough approvals,
a moderator or an admin publishes ("Publish now"); only then do the
values become official. The submitting person receives an in-app notification
(`BOOK_PROPOSAL`: published, changes requested, rejected; can be switched off in the
notification settings, no e-mail).

Moderators no longer rewrite suggestions themselves; `decision` with a `payload` is rejected with 400. `decision` remains as a shortcut and counts as a vote (if the rule is met,
it publishes directly).

## Translations, list fields, characters and your own covers (0.17)

**Translations** exist for every text of the work and every UI language: title, subtitle,
series name, description, subjects, content warnings, awards and, per character, name and
description (assigned through the original name; renaming in the editor takes the translations
along). Empty fields fall back to the original; the editor shows the original next to each
field and can take over lists of the original as a starting point. Translations
stored before 0.17 (only title/description) stay valid; the new fields have default values.
`localizeBook` (web) applies the translation of the UI language to the book page and preview; title
and description keep their order (edition in the reading language first).

**List fields** (authors, subjects, content warnings, awards, publishers, ISBNs) are
chips with a remove button; adding and editing open a dialog with an input (Enter,
pasted lists are split), sorting, correcting and, for subjects and
content warnings, suggestions. ISBNs are checked and normalized when added.

**Characters** are maintained as cards and edited in a dialog: name, description
as a proper text field with a button "Mark as spoiler" for selected words
(`||like this||`, with a preview) and a switch "The whole character is a spoiler". On the book page,
marked passages are blurred until clicked; spoiler characters stay
behind "show more" as before.

**Your own covers:** In the editor (work and editions, also when suggesting new books), an
image can be uploaded. The browser crops to 2:3 and scales to 600×900 (WebP, otherwise
JPEG). `POST /api/books/covers` (raw data, at most 1.5 MB, 150–3000 px, 20 per account and day)
stores it in `BookCoverUpload` and returns the address `/api/books/covers/<id>`, which is used like a
cover URL in the suggestion. While unpublished, `GET /api/books/covers/:id` only returns the image to the
uploading person and moderation (`no-store`); suggestions may only use your own or
already public uploads. On publishing, the uploads used become
public (immutable, one year of caching). The next upload deletes your own unpublished uploads that are
older than 30 days and not in any open suggestion. After an account is deleted,
published covers stay in the catalog (without a reference to the person). The
book export lists your own uploads.

## Author pages, history, restore and character images (0.18)

**Author pages** (`/books/authors/<id>`): Every person from a work's author names gets
a page (`BookAuthor`, linked through `BookWorkAuthor` by normalized name,
`authorKey()`; the migration backfilled existing works, and every materialization of a
work keeps the link current). Where Hardcover knows the person under exactly this
name, it provides biography, image, life dates and place (queried at most every 30 days, in the
source cache, each Hardcover ID assigned only once). Otherwise the page only shows the name. The
community adds a photo (upload 3:4), biography, biography translations, life dates, place and
website through `EDIT_AUTHOR` suggestions with the same review; Hardcover values stay in front
unless priority is requested. The page shows all linked works and, at the push of a button,
more books by the person at the sources (`GET /books/authors/:id/candidates`: external search
for the name, only results with an exactly matching author name). "Add" imports the book
(by ISBN where known), and the link is created automatically through the name. Book pages
link their authors.

**Always a reason:** Every review (including approval) and every publication needs a
reason (at least 5 characters); publishing stores it as `decisionReason`.

**History** (`GET /books/:id/history`, `GET /books/authors/:id/history`, tab "History"):
published changes with kind, changed fields, suggesting person (name),
reason, the reviews that counted (role only, no name) and the reason for publishing.
Book pages show "Last changed" in the fact sheet.

**One version back:** Before every publication, Taleshelf stores the community state
(`snapshot`: local fields and locks of work and editions or author, plus newly created
editions). Moderation can have the latest published change of a book or an author page
reverted with a reason (`POST
/moderation/books/contributions/:id/restore`): this creates a `RESTORE` suggestion that is
reviewed like any other (two moderators or one admin). On publishing, the stored values are written back, created
editions without reading entries are removed and the change is marked with `revertedAt`. Older
changes and new books (`CREATE`) cannot be reverted.

**Character images:** Characters have an optional image (upload cropped to a square
or a link from the known cover hosts), which is reviewed with the suggestion and becomes
public on publishing. `BookCoverUpload.kind` distinguishes cover, character and author images.

**Character roles (as on AniList):** protagonist, female/male lead,
main character, antagonist, supporting character, background character, only mentioned (`characterRoles`). Hardcover
only provides "only mentioned" (`only_mentioned`), plus the order and, where available, the
character biography as a description; the community sets all other roles in the character dialog.
A community role wins when merging. The book page shows characters as tiles
(image, name, description, role), sorted by role, with a filter main characters/
supporting characters/only mentioned.

**Authors as favorites:** Author pages have the heart as for people
(`FavoriteKind.AUTHOR`, `externalId` = ID of the author page). The favorites tab and profile overview
show them as "Favourite authors"; a new photo on the author page is taken over in the
favorites.

**Further changes:** New reading entries are public by default (limited by profile
and library permission; notes stay private; restricted accounts store new entries
privately; Hardcover imports keep the visibility set there). Sources are shown grouped per
provider. In the list of editions, your own edition carries the reading status ("You're reading this
edition") instead of "Read this edition". DNB titles lose MARC non-sorting control characters.

## Series, similar books and Hardcover first (0.19)

**Series:** Hardcover books bring `featured_book_series` (position, series ID, number of
main volumes) and `cached_similar_book_ids`; the source snapshot stores both as
`related` (`seriesId` `s<id>`, `seriesTotal`, `similar` as `b<id>`). Older snapshots without
`related` are reloaded in the background once a day per work when opened (cache keys
`record:v2:`/`isbn:v2:`). `BookDetail.seriesRef` leads to the series page
(`GET /books/series/:id?language=`, `/books/series/<id>`): volumes in reading order, whole
positions are main volumes (`primary`). Several books at the same position (translations,
duplicates) are reduced to the most-read one (`users_count`). Known books open
directly, others through `/books/open/hardcover/<id>` (import on opening).

**Similar books** (`GET /books/:id/similar?language=`): up to 12 books from Hardcover's
`cached_similar_book_ids`, loaded in one query and kept in the source cache.

**Author pages:** `GET /books/authors/:id/hardcover?language=` returns all of the person's books
at Hardcover (`contributions` by `author_id`) and their series (`series` by `author_id`) as
`BookAuthorCatalog`. The author page shows them in the tabs "Works" and "Series".

**Hardcover first:** The external search only asks Open Library if Hardcover does not answer
or returns fewer than 8 results (`OPEN_LIBRARY_FALLBACK`); otherwise the search reports Open Library
as "skipped". Reason: according to its own rules, Open Library is not a data backend for third parties.
Hardcover results are reordered (`rankHardcoverHits`): results within 2% of the best
text relevance (`text_match`) count as equally relevant and follow the number of readers
(`users_count`); partial volumes (fractional series position) count a tenth, omnibus editions 30%.
The result list interleaves the sources in the pattern Hardcover, Hardcover, Hardcover, DNB, Open
Library; results with a shared ISBN or the same title/author are merged.

**DNB only for Germany:** The text search only asks the DNB if the account has
`User.streamingRegion = 'DE'`; without a chosen country (and signed out), the
interface language `de` decides. Supplementary results from DNB and Open Library without an ISBN shared with a Hardcover result need an author, a publication year that is not in the future and all search words in title, subtitle or author (`supplementWorthShowing`): the DNB returns the newest entries first, including coloring sets, puzzles and announcements; Open Library's full-text search also matches descriptions. ISBN searches and ISBN syncs always ask the DNB. Hardcover books
bring the ISBN of their most-read German edition (`related.germanIsbn`, alias
`german: editions(...)` in the same query); the import looks it up at all sources, so
the German edition including DNB data ends up in the editions. Cache keys for this:
Hardcover `isbn:v3:`/`record:v3:`, DNB `isbn:v2:`/`record:v2:` (texts as NFC), search `search:v2:`.

**Interface:** Source marks are logos (`/brand/hardcover.svg`, `/brand/openlibrary.png`,
`/brand/dnb.png`, each the official mark purely to indicate the origin). The search
only names sources that were asked; sources that are not set up or were skipped and
configuration notes do not appear, "currently unavailable" does. Google Books has been taken out of
interface, search and sync (`BookSources.active()`); adapter and configuration
stay in the backend.

**DMCA:** Hardcover requires a takedown page for publicly shown images. `/copyright`
describes the report (work, location, contact, good faith, accuracy, signature),
removal or hiding of external images, forwarding to the source, counter-notice and
repeat cases; contact from `LEGAL_*`.

## Editions, suggestions in support, character languages (0.19)

**Editions from Hardcover:** On import and during the source sync, Taleshelf fetches the list of
editions for every Hardcover book (`editions` by `book_id`, without duplicates merged by
Hardcover, `users_count` descending, at most 40) in one query
(`hardcoverEditions`, cache key `editions:<id>`, metadata period). Every edition becomes an
edition record of the same work (`e<id>`). The book record notes the number
(`related.editions`); snapshots without this information are supplemented once in the background
when opened. The ISBN sync with other sources stays limited (main ISBN, German edition;
during the sync the first three editions).

**Suggestions as support tickets:** Every submitted suggestion is a ticket
(`kind = SUPPORT`, `category = BOOK_PROPOSAL`, `targetKind = BOOK_PROPOSAL`,
`sourceKey = book-proposal:<id>`, requesting person = submitting person;
`syncProposalTicket`). Status: under review `OPEN`, changes requested `WAITING`,
published `RESOLVED`, rejected/withdrawn `CLOSED`; submission, new revisions,
reviews (with role and comment), publication and withdrawal are in the ticket history.
Drafts stay private and have no ticket. The staff panel shows book, reason and all
images of the suggestion (uploads and linked images, `proposalImages`) with the link to the review page;
reviewing and approving still happens in Taleshelf. Migration
`202611290001_book_proposal_tickets` adds tickets for open suggestions. An error with the
ticket never blocks the suggestion (log warning).

**Your own suggestions:** Moderators never review their own suggestions. Admins may; their
approval counts (`tally`) and is sufficient like any admin approval.

**Images in the review:** The change view shows character images as a preview next to the
character, covers and author photos as an image; all open in full size. Only the
uploading person and moderation see unpublished uploads.

**Characters per language:** The character dialog of the edit page has tabs "Original" and
one per interface language. Name and description per language end up in
`translations[<language>].characters` (assigned through the original name; renaming and deleting
take the translations along). Role, image and spoiler apply to all languages.

**Cover strips** (`ScrollStrip`): series and similar books without a browser scrollbar, with
arrow buttons (only where there is more, not on touch devices), dragging with the mouse (dragging
does not open a book) and soft edges.

## Favorites without a status, quick actions and series (December 12, 2026)

Migrations `202612150001_book_favorites_series`, `202612150002_book_series_favorite_ids` and
`202612150003_favorites_layout_grants` (write permission of the app role on `User.favoritesLayout`).

**Favorite independent of the reading status:** `BookEntry.status` is nullable. An entry without a status
is a pure favorite (check `BookEntry_status_or_favorite`: status set, or favorite without
an end date). The heart on a book that is not in the library yet creates such an
entry (`PUT /books/:id/favorite {favorite}`) instead of "Planned"; removing the heart deletes
it. Pure favorites only appear in the reading library under "Favorites" (their own group
"Favorites only") and count in no status group and in no reading statistics, but do count in the favorites.
The Goodreads export lists them as `to-read`, the Hardcover sync does not transfer them.
The editor has the option "No status (favourite only)" for this; without a status and without a heart,
saving removes the entry.

**Quick actions:** Book page (Planned / Reading / Read / Edit next to the heart) and
covers in shelves, series and "Similar books" (on hover, as for movies: heart at the top right,
status buttons and a pencil for the global editor). A status from the bar uses
`POST /books/library/bulk` with one book and sets today's end date for "Read";
"Planned" on a book with a more advanced status opens the editor instead, so that nothing is
silently lost. External results are first added through `GET /books/resolve/...`.
For this, `GET /books/library/index` compactly returns status, heart and revision of all your own entries.

**Several books at once:** `POST /books/library/bulk {bookIds (1–100), status, date, dated,
language}` answers with `{created, updated, unchanged}`. Existing entries change their status
("Read" sets known total pages, an end date only with `dated` and only if none
exists; "Reread" from "Read" counts up), new ones start private or with the
default permission and with the default edition (see below).

**Bulk editing in the library:** "Select" in your own book library (list and grid) works as for
films: single books, whole groups, a range by Shift-click, action bar at the bottom.
`POST /books/library/bulk-edit {bookIds (1–200), action}` applies exactly one action to your own
entries: `{kind:"status",status,date}`, `{kind:"visibility",visibility}`, `{kind:"list",listId}` or
`{kind:"remove"}`. It answers with `{updated, skipped}`; books without an own entry are skipped,
never added. A status change follows the rules above without an end date, removing sets the
review to private, and books already on the list keep their place and note. Restricted accounts can
only make entries private. Private entries carry a lock in your own list.

**Series:** On the series page, the entire series can be marked as a favorite
(`FavoriteKind.BOOK_SERIES`, `externalId` = `s<Hardcover series ID>`, snapshot with name,
cover of the first main volume and author). "Mark volumes" opens a selection (preselected:
main volumes without the chosen status; quick selection all main volumes / all / none), status
"Read" or "Planned" and optionally today's end date. Unknown volumes are imported two at a time
(with progress) and then saved in one bulk call. Without a date by default, because
series added later usually have no known reading date.

**Default edition:** `preferredEdition` (contracts) chooses for new entries and the editor: first
an edition in your own language, otherwise in the original language (work, otherwise reference edition);
for Japanese, Korean and Chinese, English counts as the original (light novels, manga).
Within the language, an edition with a page count wins, then print over e-book over audiobook,
then the reference edition (`referenceEditionId` in `GET /books/:id`: the default edition from
Hardcover, `default_physical_edition`).

**Faster import:** Taleshelf now stores a new book as soon as the Hardcover record and
list of editions are there (Hardcover rate 1.1 s per query). The ISBN cross-queries at DNB and
Open Library previously ran serially before that (around 4 s) and now run in the background
(`BookIngestService.complete`); during the first 20 seconds after the import, the book page asks
for additions every 4 seconds. The source sync (`sync`) stays complete.

**Favorites on the profile:** `User.favoritesLayout` (`{blocks:[{id,visible}]}`, blocks movies,
shows, books, book series, people, characters, authors, companies) determines the order and
visibility of the favorite blocks in the profile overview; Settings → Appearance with
"Default". The favorites tab always shows everything. Saved through `PATCH /me/preferences`.
The switch "Show rankings" in the favorites tab (`favoritesLayout.ranked`) numbers all
sections by your own order, the first ten places in the accent color; it applies to everyone
who sees the profile, and is hidden while sorting.

## Data model

`BookWork` denotes a work, `BookEdition` its edition with language, publisher,
page count, format and ISBN. `BookIsbn` normalizes checked ISBN-10 to ISBN-13 and
secures uniqueness across the catalog. A personal `BookEntry` belongs to one account
and work; a composite foreign key prevents an edition of another work.

Source snapshots (`BookSource`) and approved `localFields` stay separate. The validated combination
materializes metadata for local queries (sources first, community fills gaps, locked
fields win). Missing details stay empty/null. Revisions prevent
parallel changes from being overwritten. `BookCoverUpload` holds uploaded covers (see above). `BookContributionReview` stores every vote with the
revision of the suggestion for which it was cast; `Notification.bookContributionId` and
`proposalEvent` link notifications with the suggestion. ISBN conflicts require editorial clarification.

The context is deliberately separate from the current `Media` aggregate: its contracts assume
TMDB, movie runtimes, seasons and streaming. A shared interface can
later combine the independent card contracts. Movie/TV statistics count no books.

## Cache and external load

| Resource                 | Fresh    | Still usable on errors        |
| ------------------------ | -------- | ----------------------------- |
| Search response          | 24 hours | up to 7 days after fetching   |
| Work / edition / summary | 30 days  | up to 365 days after fetching |
| Empty search             | 1 hour   | up to 24 hours                |
| Actual HTTP 404          | 6 hours  | up to 24 hours                |

Responses are stored permanently in PostgreSQL. Keys contain resource, language, page
and schema version; search texts are normalized and hashed. Redis bundles identical
fetches across instances. While a fetch is running, an old value is served immediately;
without an old value, the wait is at most three seconds, then 503.

Per source, a shared Redis slot limits the rate: Open Library **one request per
1,250 ms**, DNB 1,000 ms, Google 1,000 ms, Hardcover 1,100 ms (plan: 60/min), NYT 12.5 s
(plan: 5/min). Daily budgets below the free plans: Google 900, Hardcover 4,500, NYT 450.
The wait for the slot is at most five seconds. Without Redis, there is no external
fetch. HTTP timeout: eight seconds, response at most 2 MB, no redirects or automatic
HTTP retries. 429/503 activates a shared pause of at least 60 seconds;
`Retry-After` is respected up to 24 hours. Errors are not stored as missing books.
An error backoff per resource dampens further attempts for one minute.

External search, opening a book that is still unknown, import, "Sync with sources"
and the background update of outdated books (older than 30 days) contact sources. Details, library
and reviews read our database. Search results are not imported wholesale.
There is no crawl or complete background import. Expired response caches are
removed hourly in batches of at most 500; stored books are kept.

`OPEN_LIBRARY_ENABLED=false` disables external calls. The local catalog stays
available. `OPEN_LIBRARY_CONTACT` is the optional operator e-mail in the User-Agent.
Based on their cover ID, cover URLs point directly to `covers.openlibrary.org`, as requested by the
[Covers API](https://openlibrary.org/dev/docs/api/covers). No cover crawl or
mass download; `?default=false` allows a placeholder for a 404. The
interface links Open Library. API access is not a blanket clearance of cover rights.
Commercial operation with a lot of traffic needs coordination or dumps:
[usage rules](https://openlibrary.org/developers/api).

## API

The local search considers work titles, stored edition titles, authors and ISBN.
`preferredEdition` contains the title and cover of the preferred edition. Its internal
`id` is null for external search results; for local editions, the `openLibraryId` is
optional. This way, editions created purely locally can be selected too.

All paths start with `/api`. Writing requires a session, origin and `X-CSRF-Token`
from `/auth/session`. Strict Zod inputs and response types: `packages/contracts/src/books.ts`.

| Method / path                                                     | Purpose                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /books/search?q=…&source=local\|external&language=de&page=1` | Local by default. `external` (alias `openlibrary`) asks all active sources in parallel, merges results by ISBN/title+author (`sources`, `seed`) and reports `providers[].state`. A valid ISBN is looked up directly at every source (`isbn`). |
| `GET /books/resolve/:provider/:externalId?isbn=`                  | Opening as for movies: returns `{id}` of a known book or imports it once (`provider` also `isbn`). Without signing in; at most 60 new imports/hour per visitor.                                                                               |
| `GET /books/:id/community`                                        | Anonymous Taleshelf values (readers, favorites, reviews, status distribution, weighted rating) only from 5 people, as for movies.                                                                                                             |
| `GET /books/:id/friends`                                          | Confirmed friends with the book (status, rating, progress, favorite, review), only as far as profile, library section and entry allow it.                                                                                                     |
| `GET /books/:id/related`                                          | Books of the same series (sorted by volume) and by the same first author from the Taleshelf catalog, without a source query.                                                                                                                  |
| `POST /books/import`                                              | `{refs:[{provider,externalId}],isbn?}` (from `seed`), `{isbn}` or as before `{workId,editionId?}`. Additionally asks all remaining sources for the ISBN. Signed in only; idempotent.                                                          |
| `POST /books/:id/sync`                                            | "Sync with sources": linked sources + ISBN query at the others; once per book and day, per account at most every 5 minutes and 30/day (moderation at any time). Books also update themselves (older than 30 days).                            |
| `GET /books/providers`                                            | Sources with status, license, kind of storage and missing configuration.                                                                                                                                                                      |
| `GET /books/bestsellers`                                          | NYT lists (cached) including known Taleshelf books; `enabled:false` without a key.                                                                                                                                                            |
| `GET /books/trending?period=week\|month\|year&language=de`        | Books finished most often by Hardcover readers (aggregated catalog data, 2 requests, cached for 12 h) as importable results.                                                                                                                  |
| `GET /books/:id?page=1`                                           | Work, provenance and 40 stored editions per page.                                                                                                                                                                                             |
| `GET /books/library?status=READING&q=…&page=1`                    | Your own library, 20 entries per page.                                                                                                                                                                                                        |
| `GET /books/:id/library`                                          | Your own entry.                                                                                                                                                                                                                               |
| `PUT /books/:id/library`                                          | Complete replacement; `revision:null` creates, the current revision updates.                                                                                                                                                                  |
| `DELETE /books/:id/library?revision=…`                            | Remove your own entry and set the review to private.                                                                                                                                                                                          |
| `GET /books/users/:handle/library?page=1`                         | Readable entries; no private notes.                                                                                                                                                                                                           |
| `GET /books/:id/reviews?page=1`                                   | Readable published reviews, without a total number of hidden content.                                                                                                                                                                         |
| `GET /books/reviews/:reviewId`                                    | A readable single review.                                                                                                                                                                                                                     |
| `GET /books/:id/review`                                           | Your own review including draft/moderation status.                                                                                                                                                                                            |
| `PUT /books/:id/review`                                           | One review of your own per work; library entry required. Revision as above.                                                                                                                                                                   |
| `DELETE /books/:id/review?revision=…`                             | Delete your own review.                                                                                                                                                                                                                       |
| `POST /books/reviews/:reviewId/reports`                           | Report readable content of others with `{reason}`.                                                                                                                                                                                            |
| `POST /books/contributions`                                       | Submit metadata directly, at most 20 submissions/account in 24 hours.                                                                                                                                                                         |
| `POST /books/contributions/drafts`                                | `{revision:null,payload}` creates a private draft (at most 30 open).                                                                                                                                                                          |
| `PUT /books/contributions/:id`                                    | Save a draft with `{revision,payload}`; kind and target stay the same.                                                                                                                                                                        |
| `POST /books/contributions/:id/submit`                            | `{revision}` submits a draft (checks the revision of the target, counts towards the daily limit).                                                                                                                                             |
| `GET /books/contributions/mine?status=DRAFT&page=1`               | Your own drafts/suggestions/decisions, including `current` (before values) and `appliedPayload`.                                                                                                                                              |
| `GET /books/contributions/:id`                                    | Your own suggestion; moderation sees submitted ones, never other people's drafts.                                                                                                                                                             |
| `GET /books/contributions/:id/review`                             | Suggestion page for the submitting person (and moderation): votes, statistics, approval state.                                                                                                                                                |
| `GET /books/:id/draft`                                            | `{item}`: your own change set for this book (draft, returned or under review) or `null`.                                                                                                                                                      |
| `DELETE /books/contributions/:id`                                 | Withdraw an open suggestion or delete a draft.                                                                                                                                                                                                |
| `GET /books/export`                                               | Your own book data with notes, reviews, suggestions and reports.                                                                                                                                                                              |
| `GET /moderation/books/contributions?page=1&status=`              | Open suggestions (`PENDING`, sorted by submission) or `CHANGES_REQUESTED`; admin/moderator.                                                                                                                                                   |
| `GET /moderation/books/contributions/:id`                         | Suggestion page: suggestion with votes, statistics of the submitting person, `canReview`, `canPublish`.                                                                                                                                       |
| `POST /moderation/books/contributions/:id/reviews`                | `{verdict:"APPROVE"\|"REQUEST_CHANGES"\|"REJECT",comment}`; a comment of at least 5 characters. Your own suggestions only as an admin.                                                                                                        |
| `POST /moderation/books/contributions/:id/publish`                | Publishes as soon as two from moderation/admins or one admin have approved; notifies the person.                                                                                                                                              |
| `POST /moderation/books/contributions/:id/decision`               | Shortcut `{action:"APPROVE"\|"REJECT",reason,override?}`: counts as a vote, publishes when the rule is met. `payload` has been rejected since 0.16.                                                                                           |
| `GET /moderation/books/reports?page=1`                            | Open reports, admin/moderator.                                                                                                                                                                                                                |
| `POST /moderation/books/reports/:id/decision`                     | `{action:"HIDE"\|"DISMISS",reason}`.                                                                                                                                                                                                          |

A reading status can be created with `{revision:null,status:"READING",pagesRead:80,totalPages:334}`.
Further fields: `editionId`, `rating` (1–100/null), `favorite`, `notes`,
`rereadCount`, `visibility`, `startedAt`, `completedAt` (date/null). Otherwise, the page count
comes from the selected edition; the stored snapshot does not change with
metadata updates. "Completed" sets known total pages as progress.
Unknown reading dates are not invented; an unknown total results in `progressPercent:null`.

Without an explicit visibility, reading entries follow the default since 0.18 (public as far as profile and library allow); reviews start private. Publication needs at least 80 characters.
The most restrictive permission of profile, library section, entry and review applies.
`FOLLOWERS` means confirmed friends; blocks apply in both directions. Notes stay private.
Reviews take the score from the library. Hidden reviews stay hidden after
changes by the author. Existing MUTE/SUSPEND sanctions apply here too.

## Local additions and privacy

Work fields: title, subtitle, description, authors, subjects, first publication, series
(`{name, position}`), characters (`[{name, description, spoiler}]`, at most 80), cover ID and
cover URL; since 0.16 original title, original language (MARC code), audience
(`CHILDREN`/`MIDDLE_GRADE`/`YOUNG_ADULT`/`ADULT`), content warnings and awards (at most 30 each).
Sources: original title/language and audience from the DNB, content warnings from Hardcover tags. Edition fields additionally: subtitle, own description (language of the edition),
cover URL. Suggestions stored before 0.14 without these fields stay valid.

**Drafts:** Suggestions can be saved as a private draft (`DRAFT`), revised as often as you
like and submitted later (`PENDING`). Only submission counts towards the daily limit and
checks the revision of the target. Rejected or withdrawn suggestions can be taken over as a new
draft. Reviewing happens on the suggestion page (see above); suggestions that were approved with corrections before 0.16
keep their `appliedPayload`. Publishing writes `localFields` (requested priority
becomes `lockedFields`) and recalculates the work with the same merge logic.

`CREATE` suggests a work (optionally with a first edition/ISBNs), `EDIT_BOOK` an entire
change set (edit page), `EDIT_WORK` work fields, `EDIT_EDITION` edition fields and
`ADD_EDITION` an additional edition. Changes
contain `bookId`, `baseRevision`, `fields` and `reason`; edition changes additionally
`editionId`. New works use complete `bookWorkFields`; editions complete
`bookEditionFields`. Changes and new entries only appear after approval.

Approvals respect the revision and are transactional. Import and editing share
work locks. ISBN conflicts roll everything back; outdated suggestions stay open.
Obvious duplicate local works are caught by title/authors.

Deleting the account removes your own book data by cascade. Approved bibliographic details
stay in the catalog. The complete account export contains book tables and referenced
metadata; the worker receives no read permissions on personal book tables. The existing
movie/TV CSV stays unchanged; books are included in the JSON and can be restored from the archive.

Not included: review likes/comments, a character database across works, and a history of reading sessions.
`rereadCount` is a personal counter.

## Interface

| Route                   | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/books`                | Search in the Taleshelf catalog; "All sources" only after explicitly switching, with source badges and source status. Without a search: "Trending now" (Hardcover, week/month/year) and NYT bestsellers as cover shelves with rank. Signed in: "Currently reading".                                                                                                                                                                                                                |
| `/books/[id]`           | Work with cover, subtitle, series/volume, authors, heart right next to the reading status, friends strip; overview with description (origin), subjects, character preview, friends, "More in the series" and "More by …"; fact sheet with Taleshelf values (from 5 readers), Hardcover figures (marked as Hardcover data), pages, reading time, publisher, language, sources and sync. Tabs overview, characters (with filter and spoiler protection), editions, reviews, history. |
| `/books/library`        | Your own reading library with status filter, title search, progress, rating, permission and JSON export (`/api/books/export`).                                                                                                                                                                                                                                                                                                                                                     |
| `/books/contributions`  | Tabs "Submitted" and "Drafts"; edit/submit/delete drafts, open the suggestion page, withdraw open or returned suggestions, suggest a new book (`?new=1`).                                                                                                                                                                                                                                                                                                                          |
| `/books/[id]/edit`      | Edit page with tabs, origin per field, draft, "My changes", preview and submission.                                                                                                                                                                                                                                                                                                                                                                                                |
| `/books/proposals/[id]` | Suggestion page like a pull request: diff, preview, history, person, approval state, reviewing and publishing.                                                                                                                                                                                                                                                                                                                                                                     |
| `/books/reviews/[id]`   | A single readable review.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/u/[username]/books`   | Profile tab with the entries the viewer may see, without notes.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/moderation/books`     | Queue of open suggestions (person, scope, approvals, "Ready") with a link to the suggestion page; hide/dismiss reported book reviews with a logged reason.                                                                                                                                                                                                                                                                                                                         |

The reading entry editor (book page, reading library) edits status, edition, pages read and
total, rating on your personal scale, favorite, reading dates, rereads,
permission and private notes. An end date sets
"Read", page progress on a planned book sets "Reading". On the book page,
"+10 pages" raises the progress directly. Suggestions only send changed fields (as does the change set of the edit page); ISBNs
are checked before sending. Covers come directly from their source with a placeholder on a 404;
source and license notice are linked on the search and book page. The interface is translated into all
five UI languages; domain-specific API errors appear in German, as everywhere.

## Validation

`pnpm check`, `pnpm format:check`, `pnpm test -- tests/unit/books.test.ts tests/unit/book-sources.test.ts`
(merge priorities, license/cover rules, DNB MARC21, Google, Hardcover and NYT adapters).
`scripts/test-books.mjs` checks real PostgreSQL/Redis invariants with its own temporary
fixtures and without external book queries. `pnpm test:e2e tests/e2e/books.spec.ts` checks
OIDC, CSRF and backend boundaries as well as the browser flow search → book → reading status → reading library
→ review draft against the local stack. The migration is additive.
