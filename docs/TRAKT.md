# Trakt account connection

A Trakt account can be connected under **Settings → Connections**. The card contains a configurable
**sync** for history, ratings, watchlist, favorites, episode ratings and custom lists (direction per
data type, rules for the first sync and for conflicts, manual or automatic every 1–24 hours). What
the sync does not compare continuously (reviews, dropped shows and season ratings) is fetched by
"Import everything once" as a regular Trakt import with preview and undo (see
[DATA_TRANSFERS.md](DATA_TRANSFERS.md)). Taleshelf writes to Trakt if a sync direction or a one-time
action in the review editor allows it.

## Setup

1. Create an app at [trakt.tv/oauth/applications](https://trakt.tv/oauth/applications).
2. Register `<APP_ORIGIN>/api/me/trakt/callback` as the redirect URI, locally
   `http://localhost:4180/api/me/trakt/callback`. Trakt compares the address character by character,
   including upper and lower case.
3. Enter the client ID as `TRAKT_CLIENT_ID` in `.env` (locally or on the server, never in the
   repository) and restart the API:

   ```sh
   docker compose up -d --no-deps api
   ```

If the public address differs from `APP_ORIGIN`, `TRAKT_REDIRECT_URI` sets it explicitly. If
`TRAKT_CLIENT_ID` stays empty, the connections page openly shows "Not set up". Importing a Trakt
export file still works in that case.

## Sign-in with PKCE

By default, Trakt no longer issues a client secret for new apps. Taleshelf therefore signs in with
PKCE (Proof Key for Code Exchange, method `S256`):

- Every sign-in creates a new verifier and the matching `code_challenge`. Both are stored in Redis for
  ten minutes together with the state and are bound to the original Taleshelf session.
- The return only exchanges the code if state, session and account match. The verifier is sent to
  Trakt, but no secret.
- Sign-in, token exchange and sign-out run through `auth.trakt.tv`, data requests through
  `api.trakt.tv`.
- Access and refresh tokens are stored AES-GCM-encrypted (with `SESSION_ENCRYPTION_KEY`) in the table
  `TraktConnection`.

## Sync

Rules (`TraktConnection`, `PUT /api/me/trakt`):

| Setting           | Values                                                    |
| ----------------- | --------------------------------------------------------- |
| Direction         | Trakt → Taleshelf only, Taleshelf → Trakt only, both, off |
| Per data type     | on/off and its own direction or "Use overall direction"   |
| First sync        | Merge, prefer Taleshelf, prefer Trakt                     |
| Conflicts         | Skip and show, Taleshelf wins, Trakt wins                 |
| Transfer removals | off (default) or on; never applies to watch events        |
| Schedule          | Manual only, or automatic every 1, 3, 6, 12 or 24 hours   |

Process (`TraktSyncRun`, `TraktSyncTask`):

1. **Preview** (`POST /api/me/trakt/preview`): Taleshelf reads Trakt and its own library and creates a
   plan, but writes nothing. The card shows counts, examples and conflicts. A preview is valid for one
   hour; changed rules discard it.
2. **Run** (`POST /api/me/trakt/sync`): in the preview, every disputed field can be given a source, as
   far as the settings for direction and removal allow it. Without a choice the conflicting title stays
   open. Taleshelf reads the Trakt state again, checks its own library and skips titles that changed in
   the meantime. Writes to Trakt are batched.
3. **Automatic:** after the first confirmed sync, the server starts a run by itself at the chosen
   interval with the stored rules and without a preview. Conflicts stay unchanged and appear in the
   card.

An interrupted run can be resumed; every step is repeatable without writing twice.

**Ratings, watchlist and favorites** follow the same rules as the TMDB sync: for each title, Taleshelf
remembers the state of both sides after the last sync (`TraktSyncItem`). From the second sync onwards,
the side that has changed since then wins; the conflict rule only applies if both have changed. Trakt
rates in whole points: Taleshelf sends 7.5 as 8 and does not treat 7.8 and 8 as a difference, so nothing
jumps back and forth. A title that has already been watched or started in Taleshelf does not return to
the watchlist.

**History** is only added to, never deleted. The comparison counts how often each movie or episode was
watched per day on each side:

- _Trakt → Taleshelf:_ missing watch events become an import with `autoConfirm`
  (`trakt-sync.json.gz`). It runs through the regular pipeline (matching, episodes from TMDB, duplicate
  protection per day) and can be undone under "Data" for seven days. Titles without an unambiguous match
  are skipped. Later runs only read watch events from the last state onwards (`historyCursor`, with one
  day of overlap). If another transfer is open, the watch events follow with the next run.
- _Taleshelf → Trakt:_ watch events with an exact day go to Trakt once; Taleshelf remembers every event
  that was sent, already existed at Trakt or is unknown there (`TraktHistoryExport`) and never sends it
  again, not even after a deletion at Trakt. Events with only a month/year or without a date stay in
  Taleshelf because Trakt needs a point in time; the card states their number.

**Episode ratings and custom lists** (since December 17, 2026, migration
`202612240002_sync_lists_episode_ratings`) run after the titles and before the history as a separate,
repeatable step. Taleshelf remembers the state of both sides per episode (`SyncEpisodeRating`) and per
list entry (`SyncListLink.base`); one-sided changes are transferred, simultaneous ones are decided by the
conflict rule, removals only with **Transfer removals**. After a change of direction, only additions are
transferred. Episode ratings go to Trakt in whole points (`/sync/ratings`, `/sync/ratings/remove`); Trakt
ratings are only applied to episodes that are marked as watched in Taleshelf. Lists (`/users/me/lists`)
are paired through an existing mapping, otherwise by name; whatever is missing on one side is created
there as private (Taleshelf at most 50 lists with 2,000 titles each). Names and descriptions follow
one-sided changes. Entire lists are never deleted: if a list disappears on one side, only the mapping
ends. The former option "Automatically import missing episode ratings" becomes an episode rating sync in
the import direction. Preview and result show the counts separately.

Free Trakt accounts have upper limits (for example for the watchlist and custom lists). If Trakt rejects
a write for that reason (HTTP 420), the previous state of this data type is kept for the affected titles
and the run ends "with open items" and a notice. Titles that Trakt does not know are treated the same way.

Disconnecting deletes credentials and the sync state; data that has already been transferred stays on
both sides. If a different Trakt account is connected later, the sync starts over.

## Individual reviews

In the movie and show review editor, your own Trakt versions can be compared by title. A selected version
can be copied into the Taleshelf form, explicitly replaced on publishing or deleted separately on Trakt.
Taleshelf sends public English reviews with at least 200 words. Trakt receives the text and the spoiler
flag. Before a write, account, title match and displayed version are checked again. If the write is not
confirmed, the Taleshelf review stays saved and the interface shows the error. Deleting in Taleshelf does
not trigger a write to Trakt. Trakt may refuse to delete older reviews with replies.

## Development and production status

Every Trakt app starts in the status **Development**:

- Only the person who owns the app and up to 16 invited people can sign in (Trakt developer page of
  the app › Members). What counts is the Trakt account signed in to in the browser. For everyone else,
  Trakt shows its consent page but then refuses the token with `invalid_grant (this user is not allowed
to sign in to this client)`. Taleshelf says so in the settings and logs the reason.
- Every redirect URI is allowed, including `localhost`. That is enough for local testing.

Operation with all users needs **production access**:

- Trakt issues a separate client ID for it. The development app remains a test environment.
- Production apps only allow `https://` redirects on your own domain, no `localhost`.
- On the server, `TRAKT_CLIENT_ID` therefore holds the production client ID, locally the development
  client ID.

## Token renewal and client secret

According to Trakt, an access token is valid for seven days. Taleshelf renews it shortly before expiry as
soon as a request or sync is due. Refresh tokens are valid only once: every renewal returns a new pair,
which Taleshelf stores immediately. Two renewals for the same account never run at the same time (Redis
lock `trakt:refresh:<account>`).

**It is open whether renewal works without a secret.** The Trakt documentation says that a server that
exchanges and renews tokens itself should request a secret when creating the app and state the reason.
Whether renewal also works without a secret for pure PKCE apps is not described unambiguously.

- **Without a secret:** if renewal fails, Taleshelf marks the connection as expired. After about seven
  days the card shows "Reconnect"; settings and sync state are kept, automatic syncs pause until then.
- **With a secret:** for permanent operation, a client secret can be requested from Trakt and entered as
  `TRAKT_CLIENT_SECRET`. Taleshelf then sends it automatically with token exchange, renewal and sign-out.
  No further changes are necessary.

Trakt cannot renew accounts that were connected before it changed its sign-in (`invalid_grant`, "session
not found"). Reconnecting once helps here as well.

## Limits

- One complete import per account every two minutes. No new one starts while a transfer is open.
- One sync per account at a time; a new preview at most every 15 seconds.
- At most 100 custom lists and 400 pages per endpoint. The compressed download may be at most 10 MB,
  otherwise Taleshelf asks for the Trakt data export as a file.
- Per signed-in account, Trakt allows 500 reads in five minutes and one write per second. Taleshelf writes
  in batches (up to 100 entries per request) with pauses. If Trakt answers with 429, Taleshelf waits for
  the stated time and tries again.

## Brand

The Trakt card and "About Taleshelf" show the official, unmodified Trakt mark
(`apps/web/public/brand/trakt-mark.svg`) with the required notice that Taleshelf uses Trakt but is not
endorsed or certified by Trakt. The mark may not be recolored, rotated or become part of the Taleshelf
logo.
