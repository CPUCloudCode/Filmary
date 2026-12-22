# TMDB account connection and sync

Your own TMDB account can be connected under **Settings → Connections**. Taleshelf
remains the store for personal data. The connection also works when both sides already have filled
libraries; manual transfers start with a preview that can be checked.

## Setup and security

The API uses the existing server-side `TMDB_ACCESS_TOKEN` (API Read Access Token),
no additional client ID and no additional client secret. Without configuration, an open
notice appears. `APP_ORIGIN` determines the public callback address.

`POST /api/tmdb/connect` checks Taleshelf session, origin and CSRF and creates a TMDB request token.
Consent is given on TMDB. The callback checks a random one-time state, the
original Taleshelf session, the request token and the consent; the state is valid for ten minutes.
The API exchanges the token for a session and checks the TMDB account. Unique DB constraints
prevent the same TMDB account from belonging to several Taleshelf accounts at the same time.

Sessions are encrypted with `SESSION_ENCRYPTION_KEY` and never output in the browser, in previews,
logs or data exports. Personal TMDB responses are not stored in the metadata cache.
Reconnecting the same account keeps settings and progress; switching
the TMDB account removes old mappings and runs but keeps all Taleshelf entries.
Disconnecting and deleting the account revoke the session on a best-effort basis and remove local credentials.
This also works if an old session can no longer be decrypted after a key change.

## Data and limits

| Data                                                    | TMDB → Taleshelf                                       | Taleshelf → TMDB                             |
| ------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------- |
| Movie/show ratings                                      | Yes, 0.5–10 converted to 1–100                         | Yes, rounded to half TMDB points             |
| Favorites                                               | Yes                                                    | Yes                                          |
| Watchlist                                               | As "Planned", without replacing active watch statuses  | Only the status "Planned"                    |
| Own public reviews                                      | Optionally as private drafts with spoiler protection   | No documented TMDB API write access          |
| Own TMDB lists                                          | Yes, with the v4 list approval (new lists are private) | Yes, with the v4 list approval (new private) |
| Episode ratings                                         | Yes, only for watched episodes                         | Yes, rounded to half TMDB points             |
| Watch events, completed status, episode progress, notes | Not transferred                                        | Not transferred                              |

TMDB guest sessions only allow numeric ratings. They give no access to
reviews or to a person's account. For the personal sync, Taleshelf uses the
authorized account session. Removed movie and show ratings go to TMDB with the next sync
if the rating direction allows export and **Transfer removals** is active.

**Overview and lists/episode ratings (since December 6, 2026, without a migration):** on request, the
connection card shows for each data type (ratings, favorites, watchlist, own lists,
episode ratings) how many entries the TMDB account and Taleshelf have and how they are synced
(`GET /api/tmdb/overview`, first pages of the account lists, cached for five minutes).
"Fetch lists and episode ratings" (`POST /api/tmdb/extras`) reads own lists (v3
`account/{id}/lists`, `list/{id}`, at most 100 lists) and rated episodes
(`account/{id}/rated/tv/episodes`, without specials) and turns them into a normal import with
preview, conflict rule and undo (`tmdb-account.json.gz`, internally in the Trakt format).
Lists become private Taleshelf lists with order and description; episode ratings keep
half points and only apply to episodes already watched. In the rating menu of a rated episode
you can send the rating to TMDB individually. Taleshelf shows the previous and the rounded new
TMDB rating for confirmation and checks account and values again when writing. In automatic
runs, the continuous sync handles both data types (see below).

**Continuous sync of lists and episode ratings (since December 17, 2026, migration
`202612240002_sync_lists_episode_ratings`):** "Episode ratings" and "Custom lists" are separate
data types with a switch and direction like ratings or watchlist; they follow the same first sync and
conflict rule and the switch **Transfer removals**. For each episode and each
list entry, Taleshelf remembers the state of both sides after the last sync (`SyncEpisodeRating`,
`SyncListLink`): a one-sided change moves in the allowed direction, simultaneous changes
are decided by the conflict rule, otherwise both stay as they are. After a change of direction, only
additions are transferred, never removals. Episode ratings go to TMDB rounded to half TMDB points
(`tv/{id}/season/{n}/episode/{n}/rating`); TMDB ratings are only applied to episodes that are
marked as watched in Taleshelf. The former option "Automatically import missing episode ratings"
becomes an episode rating sync in the import direction.

TMDB only writes lists through the v4 API with a separate user approval. **Approve lists on TMDB**
(`POST /api/tmdb/lists/connect`) creates a request token with the application token and leads to the
TMDB approval page; the return path (`GET /api/tmdb/lists/callback`) is bound to the
Taleshelf session like the account connection, exchanges the token for a v4 access token and uses a
short-lived, immediately revoked v3 session to check that the approval belongs to the connected TMDB account.
The access token is stored encrypted in `TmdbConnection.listToken`. **Revoke approval**
(`DELETE /api/tmdb/lists`), disconnecting and account deletion sign it out at TMDB and remove the
list mappings. Without the approval, the list sync does not run; the one-time transfer with
"Fetch lists and episode ratings" still works.

Lists are paired first through an existing mapping, then by name (case-insensitive);
whatever is missing on the other side is created there as private (Taleshelf at most 50 lists
with 2,000 titles each). Names and descriptions follow one-sided changes. Entire lists are never
deleted: if a list is deleted on one side, only the mapping ends, the other list stays
and is not created again. TMDB titles that Taleshelf does not know yet are created with real
TMDB metadata; the preview counts unknown or rejected entries as "not
transferable".

A rating invents neither watch events nor a completed status. A completed
movie without a selected rating, favorite or watchlist assignment has no corresponding
tracking entry at TMDB. Taleshelf's precise rating is kept if it corresponds to the same rounded
TMDB rating. New library entries are always private; existing visibility,
notes, tags, watch events and progress are kept.

Reviews are only searched for the synced titles and the chosen language, not as a
complete list of all reviews of a TMDB account. The author must match exactly the TMDB username
confirmed by the session; display names are not sufficient. Before the transfer,
the current review is checked again for author, title assignment and text version. Existing
Taleshelf reviews are kept. Optionally, only unchanged, previously imported
private drafts may be updated. A fingerprint also protects changes to title and
spoiler settings. Published, moderated or self-edited texts are not
overwritten; imported drafts that were deleted on purpose do not reappear. Texts over
12,000 characters or empty texts are visibly skipped and not silently shortened.

## Personalization and priority

Default for new connections: **Import only**, **Manual only**, all three data types active,
each direction **Use overall direction**, **Merge**, **Skip conflicting titles**.
Removals, reviews, draft updates and the public profile badge are off.

The overall sync can be set to import, export, both directions or off. Rating,
favorite and watchlist can be switched off individually or given their own direction.
Off switches off the entire data sync including direction overrides; the profile badge
can still be switched independently. Every export can transfer selected private values to TMDB,
where the visibility settings there apply; this is explained directly in the interface.

Three strategies are available for the first merge:

- **Merge:** fill in missing ratings, combine favorites and planned titles.
  Different existing ratings follow the chosen conflict rule.
- **Prefer Taleshelf:** Taleshelf is the preferred source for the first mapping.
- **Prefer TMDB:** TMDB is the preferred source for the first mapping.

In later syncs, field snapshots compare both sides. A one-sided change wins,
as far as the allowed direction may transfer it. Simultaneous changes and remaining
differing ratings follow **Taleshelf wins**, **TMDB wins** or **Skip conflicting titles**.
The latter skips the entire title including other fields. TMDB v3 provides no
reliable shared modification time; no supposedly "newer" value is invented.
A change of direction rebuilds the affected field base conservatively; switched-off fields
write no new base and change no data.

**Transfer removals** is a separate switch that is off by default. Only with it
may the removal of a rating, a favorite or a planned title clear the other side.
Even preferred sources may not replace existing values with empty ones without this option.
Library entries, reviews, watch events and episode progress are never deleted by the
sync. Active watch statuses are not overwritten even with removals switched on.

## Preview, large libraries and resuming

1. **Save**, then **Create preview**. All selected TMDB lists are read page by page.
   Changed totals, duplicate IDs and incomplete pages abort the preparation
   before missing values could be interpreted as removals.
2. The preview shows planned imports, updates, exports, removals, conflicts,
   review drafts and examples with initial and target values. It is valid for one hour.
   Different data rules or a different connected account invalidate it. Badge and schedule
   do not change the data plan. The badge switch saves immediately and also works during a run.
3. **Apply preview** transfers exactly the stored plan. Before changes, TMDB state,
   local revision and, where applicable, the source review are checked again. Titles that changed
   in the meantime are skipped and need a new preview.
   Disputed fields can be chosen individually from Taleshelf or TMDB per title in the preview.
   The selection respects direction, removal option and active watch statuses. Titles without
   a complete selection stay open.
4. Progress and individually confirmed writes are stored in `TmdbSyncRun` and `TmdbSyncTask`.
   Batches process at most 100 titles or about 30 seconds and are
   continued. A process restart reads the stored progress; completed titles
   are not written again. An interrupted preparation is rebuilt from scratch without personal
   changes so that a consistent preview results.

Before every rating write, the desired watchlist restoration is stored:
TMDB can automatically clear the watchlist when a title is rated. Even with the watchlist sync switched
off, the previously chosen state is preserved. If a response is lost after a write that actually
happened, the next attempt reads the state again and reconciles the unknown
outcome with the stored intention. Values already confirmed are not blindly repeated.
Local changes, drafts, snapshots and the completion of a title are stored together with
an optimistic concurrency check in one DB transaction.

Read errors are retried a limited number of times. Titles with temporary write errors get three
attempts and then a visible error; **Resume failed titles** keeps steps that were already
confirmed. Expired or revoked sessions require a new connection and
hide the public TMDB badge. Resuming is limited to 24 hours and unchanged settings.
Conflicts, titles changed in the meantime and ended runs need a new preview.

**Stop sync** stops further titles but does not reset data that has already been transferred.
A title in progress may still complete a watchlist repair made necessary by its rating call.
All private runs stay in the API process and use its DB role; the metadata/mail worker
receives neither personal table rights nor session keys. Processing locks apply
across instances, are renewed and are checked before changes. A lock
orphaned after a crash expires after 60 seconds at the latest.

The optional automatic sync runs at the chosen interval (1, 3, 6, 12 or 24 hours, default 6) with the stored rules
after a first run has been confirmed manually. It needs no new confirmation per run.
Completed or ended plans are removed after seven days; connection and
field snapshots stay until disconnection. All API requests share the existing global
TMDB budget, background syncs its slower bulk lane.

The list limit is 500 pages per selected TMDB list. A run is valid for at most
24 hours. During an external write, TMDB cannot guarantee perfect isolation against simultaneous
changes on its website because there is no atomic version check; fresh
reads, fixed intentions and local transactions limit this remaining window.

## Checks

- `pnpm check`: build, type check, lint and unit tests.
- `pnpm test:e2e tests/e2e/tmdb-connections.spec.ts tests/e2e/account-deletion.spec.ts`:
  real local sign-in, real approval URL, CSRF, callback errors, settings, preview,
  confirmation, cancellation, mobile display and account deletion. Connected UI states are only
  simulated in the test browser; no personal TMDB account is changed.
- `docker compose run --rm --no-deps dbtools scripts/test-tmdb.mjs`: constraints, roles,
  export without session keys and deletion cascades.
- `docker compose run --rm --no-deps dbtools scripts/test-tmdb-sync.mjs`: real local DB with
  900 movie, 37 show and 20 additional TMDB test titles, 957 stored plans, a new
  DB client during processing, a lost write response, parallel changes,
  reviews, deletion tombstones, unchanged watch events/episodes and the profile badge through the real API.
  Provider responses are isolated; all fixture data is removed afterwards.
- `docker compose run --rm --no-deps dbtools scripts/test-sync-extras.mjs`: lists and
  episode ratings against the real local DB with an in-memory provider (preview without
  writing, rounding, watched episodes only, pairing by name, removals, conflicts, deleted
  lists, changes of direction). `tests/database/sync-baselines.sql` checks constraints and the
  forgetting of sync states on disconnection, account change and revocation of the list approval.

A complete live sync of a personal TMDB account still needs that person's own
approval. Official references: [session flow](https://developer.themoviedb.org/reference/authentication-how-do-i-generate-a-session-id),
[application token](https://developer.themoviedb.org/docs/authentication-application),
[account states](https://developer.themoviedb.org/reference/movie-account-states),
[ratings and watchlist](https://developer.themoviedb.org/reference/movie-add-rating),
[reading reviews](https://developer.themoviedb.org/reference/review-details).
