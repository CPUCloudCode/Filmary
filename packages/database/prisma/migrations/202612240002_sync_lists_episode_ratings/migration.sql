-- Continuous sync of own lists and episode ratings with Trakt and TMDB.
-- The former "fill missing episode ratings" option becomes the import direction of the new
-- episode rating sync, so connections keep doing what they did.
ALTER TABLE "TraktConnection"
  ADD COLUMN "syncEpisodeRatings" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "episodeRatingsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "syncLists" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "listsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT';
UPDATE "TraktConnection"
SET "syncEpisodeRatings" = true, "episodeRatingsDirection" = 'IMPORT'
WHERE "importEpisodeRatings";
ALTER TABLE "TraktConnection" DROP COLUMN "importEpisodeRatings";

ALTER TABLE "TmdbConnection"
  ADD COLUMN "syncEpisodeRatings" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "episodeRatingsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "syncLists" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "listsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  -- TMDB v4 user access token (encrypted like the session) for writing own lists.
  ADD COLUMN "listToken" TEXT,
  ADD COLUMN "listAccountId" VARCHAR(40);
UPDATE "TmdbConnection"
SET "syncEpisodeRatings" = true, "episodeRatingsDirection" = 'IMPORT'
WHERE "importEpisodeRatings";
ALTER TABLE "TmdbConnection" DROP COLUMN "importEpisodeRatings";

-- Both sides of an episode rating after the last sync: tells real changes from old values.
-- `local` is the Taleshelf score (1–100), `remote` the provider score in tenths (Trakt 10–100,
-- TMDB 5–100). `direction` is the rule the baseline was written with; another rule rebuilds it.
CREATE TABLE "SyncEpisodeRating" (
  "userId" UUID NOT NULL,
  "provider" VARCHAR(8) NOT NULL,
  "episodeId" UUID NOT NULL,
  "local" SMALLINT,
  "remote" SMALLINT,
  "direction" VARCHAR(16) NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SyncEpisodeRating_pkey" PRIMARY KEY ("userId", "provider", "episodeId"),
  CONSTRAINT "SyncEpisodeRating_provider_check" CHECK ("provider" IN ('trakt', 'tmdb')),
  CONSTRAINT "SyncEpisodeRating_values_check" CHECK (
    ("local" IS NULL OR "local" BETWEEN 1 AND 100) AND ("remote" IS NULL OR "remote" BETWEEN 1 AND 100))
);
CREATE INDEX "SyncEpisodeRating_episodeId_idx" ON "SyncEpisodeRating"("episodeId");
ALTER TABLE "SyncEpisodeRating"
  ADD CONSTRAINT "SyncEpisodeRating_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "SyncEpisodeRating_episodeId_fkey" FOREIGN KEY ("episodeId")
    REFERENCES "Episode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A Taleshelf list paired with a list of the connected account. Lists are never deleted by the
-- sync: a list deleted on one side only loses its pairing (`listId` NULL or remoteGone).
-- `base` holds per title ("MOVIE:603") whether it was in the Taleshelf and the remote list.
CREATE TABLE "SyncListLink" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "provider" VARCHAR(8) NOT NULL,
  "remoteId" VARCHAR(64) NOT NULL,
  "listId" UUID,
  "remoteGone" BOOLEAN NOT NULL DEFAULT false,
  "direction" VARCHAR(16) NOT NULL,
  "localName" VARCHAR(100) NOT NULL DEFAULT '',
  "remoteName" VARCHAR(100) NOT NULL DEFAULT '',
  "localDescription" VARCHAR(500) NOT NULL DEFAULT '',
  "remoteDescription" VARCHAR(500) NOT NULL DEFAULT '',
  "base" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SyncListLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SyncListLink_provider_check" CHECK ("provider" IN ('trakt', 'tmdb'))
);
CREATE UNIQUE INDEX "SyncListLink_userId_provider_remoteId_key"
  ON "SyncListLink"("userId", "provider", "remoteId");
CREATE UNIQUE INDEX "SyncListLink_provider_listId_key" ON "SyncListLink"("provider", "listId");
CREATE INDEX "SyncListLink_listId_idx" ON "SyncListLink"("listId");
ALTER TABLE "SyncListLink"
  ADD CONSTRAINT "SyncListLink_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "SyncListLink_listId_fkey" FOREIGN KEY ("listId")
    REFERENCES "CustomList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Disconnecting or switching the remote account starts the sync from scratch, like the
-- title snapshots that cascade with the connection.
CREATE FUNCTION taleshelf_forget_sync_baseline() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  name text := CASE TG_TABLE_NAME WHEN 'TraktConnection' THEN 'trakt' ELSE 'tmdb' END;
BEGIN
  DELETE FROM public."SyncEpisodeRating" WHERE "userId" = OLD."userId" AND provider = name;
  DELETE FROM public."SyncListLink" WHERE "userId" = OLD."userId" AND provider = name;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION taleshelf_forget_sync_baseline() FROM PUBLIC;
CREATE TRIGGER taleshelf_trakt_forget_baseline AFTER DELETE ON "TraktConnection"
  FOR EACH ROW EXECUTE FUNCTION taleshelf_forget_sync_baseline();
CREATE TRIGGER taleshelf_trakt_switch_baseline AFTER UPDATE OF "traktUserId" ON "TraktConnection"
  FOR EACH ROW WHEN (OLD."traktUserId" IS DISTINCT FROM NEW."traktUserId")
  EXECUTE FUNCTION taleshelf_forget_sync_baseline();
CREATE TRIGGER taleshelf_tmdb_forget_baseline AFTER DELETE ON "TmdbConnection"
  FOR EACH ROW EXECUTE FUNCTION taleshelf_forget_sync_baseline();
CREATE TRIGGER taleshelf_tmdb_switch_baseline AFTER UPDATE OF "tmdbUserId" ON "TmdbConnection"
  FOR EACH ROW WHEN (OLD."tmdbUserId" IS DISTINCT FROM NEW."tmdbUserId")
  EXECUTE FUNCTION taleshelf_forget_sync_baseline();
-- Revoking the v4 list approval or approving another account drops the list pairings only.
CREATE FUNCTION taleshelf_forget_tmdb_list_links() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public."SyncListLink" WHERE "userId" = OLD."userId" AND provider = 'tmdb';
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION taleshelf_forget_tmdb_list_links() FROM PUBLIC;
CREATE TRIGGER taleshelf_tmdb_lists_baseline AFTER UPDATE OF "listAccountId" ON "TmdbConnection"
  FOR EACH ROW WHEN (OLD."listAccountId" IS DISTINCT FROM NEW."listAccountId")
  EXECUTE FUNCTION taleshelf_forget_tmdb_list_links();

-- TMDB runs: result of the list and episode rating step once it ran (null: still to do).
ALTER TABLE "TmdbSyncRun" ADD COLUMN "extras" JSONB;
