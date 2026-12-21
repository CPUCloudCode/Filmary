-- Run against an isolated test database or restore. Roll back fixture writes and cleanup.
BEGIN;
DO $$
DECLARE
  owner uuid := gen_random_uuid();
  show uuid := gen_random_uuid();
  season uuid := gen_random_uuid();
  episode uuid := gen_random_uuid();
  list uuid := gen_random_uuid();
  failed boolean;
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt")
  VALUES (owner, 'https://test.invalid', owner::text,
    'base_' || left(replace(owner::text, '-', ''), 12), 'Sync baseline fixture', now());
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region)
  VALUES (show, 'TV', 'Baseline show', 'Baseline show', 'de-DE', 'DE');
  INSERT INTO "Season" (id, "mediaId", number, name) VALUES (season, show, 1, 'S1');
  INSERT INTO "Episode" (id, "seasonId", "mediaId", number, title) VALUES (episode, season, show, 1, 'E1');
  INSERT INTO "CustomList" (id, "userId", name, "updatedAt") VALUES (list, owner, 'Liste', now());
  INSERT INTO "TraktConnection" ("userId", "traktUserId", username, "accessToken", "refreshToken", "expiresAt", "updatedAt")
  VALUES (owner, 'trakt-' || owner::text, 'reader', 'x', 'x', now() + interval '1 day', now());
  INSERT INTO "TmdbConnection" ("userId", "tmdbUserId", username, "sessionToken", "listAccountId", "updatedAt")
  VALUES (owner, 2000000000 - (random() * 1000000)::int, 'reader', 'x', 'v4-account', now());

  -- Former "fill missing episode ratings" switch is gone, the new switches start off.
  ASSERT NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name IN ('TraktConnection', 'TmdbConnection') AND column_name = 'importEpisodeRatings'
  ), 'Former column removed';
  ASSERT (SELECT NOT "syncEpisodeRatings" AND NOT "syncLists" AND "episodeRatingsDirection" = 'INHERIT'
    FROM "TraktConnection" WHERE "userId" = owner), 'New Trakt switches default to off';

  -- Values outside the scales are refused.
  BEGIN
    INSERT INTO "SyncEpisodeRating" ("userId", provider, "episodeId", "local", "remote", direction)
    VALUES (owner, 'trakt', episode, 101, 80, 'TWO_WAY');
    failed := false;
  EXCEPTION WHEN check_violation THEN failed := true;
  END;
  ASSERT failed, 'Ratings stay within 1–100';
  BEGIN
    INSERT INTO "SyncListLink" (id, "userId", provider, "remoteId", "listId", direction)
    VALUES (gen_random_uuid(), owner, 'simkl', 'x', list, 'TWO_WAY');
    failed := false;
  EXCEPTION WHEN check_violation THEN failed := true;
  END;
  ASSERT failed, 'Only Trakt and TMDB pair lists';

  INSERT INTO "SyncEpisodeRating" ("userId", provider, "episodeId", "local", "remote", direction)
  VALUES (owner, 'trakt', episode, 84, 80, 'TWO_WAY'), (owner, 'tmdb', episode, 84, 85, 'TWO_WAY');
  INSERT INTO "SyncListLink" (id, "userId", provider, "remoteId", "listId", direction, base) VALUES
    (gen_random_uuid(), owner, 'trakt', 'trakt-1', list, 'TWO_WAY', '{"MOVIE:603": [true, true]}'),
    (gen_random_uuid(), owner, 'tmdb', 'tmdb-1', list, 'TWO_WAY', '{}');
  BEGIN
    INSERT INTO "SyncListLink" (id, "userId", provider, "remoteId", "listId", direction)
    VALUES (gen_random_uuid(), owner, 'trakt', 'trakt-2', list, 'TWO_WAY');
    failed := false;
  EXCEPTION WHEN unique_violation THEN failed := true;
  END;
  ASSERT failed, 'A Taleshelf list pairs with one list per provider';

  -- A deleted Taleshelf list only ends the pairing.
  DELETE FROM "CustomList" WHERE id = list;
  ASSERT (SELECT count(*) FROM "SyncListLink" WHERE "userId" = owner AND "listId" IS NULL) = 2,
    'Pairings outlive a deleted list, without it';

  -- Revoking the TMDB list approval drops TMDB list pairings only.
  UPDATE "TmdbConnection" SET "listAccountId" = NULL, "listToken" = NULL WHERE "userId" = owner;
  ASSERT NOT EXISTS (SELECT 1 FROM "SyncListLink" WHERE "userId" = owner AND provider = 'tmdb'),
    'List approval revoked';
  ASSERT EXISTS (SELECT 1 FROM "SyncEpisodeRating" WHERE "userId" = owner AND provider = 'tmdb'),
    'Episode ratings stay with the TMDB session';

  -- Another remote account starts from scratch; other settings changes keep the baselines.
  UPDATE "TraktConnection" SET username = 'renamed' WHERE "userId" = owner;
  ASSERT EXISTS (SELECT 1 FROM "SyncEpisodeRating" WHERE "userId" = owner AND provider = 'trakt'),
    'Unrelated updates keep the baseline';
  UPDATE "TraktConnection" SET "traktUserId" = 'other-' || owner::text WHERE "userId" = owner;
  ASSERT NOT EXISTS (SELECT 1 FROM "SyncEpisodeRating" WHERE "userId" = owner AND provider = 'trakt'),
    'Switched Trakt account';
  ASSERT NOT EXISTS (SELECT 1 FROM "SyncListLink" WHERE "userId" = owner AND provider = 'trakt'),
    'Switched Trakt account drops list pairings';
  ASSERT EXISTS (SELECT 1 FROM "SyncEpisodeRating" WHERE "userId" = owner AND provider = 'tmdb'),
    'Trakt changes leave TMDB alone';

  -- Disconnecting forgets the baseline of that provider.
  DELETE FROM "TmdbConnection" WHERE "userId" = owner;
  ASSERT NOT EXISTS (SELECT 1 FROM "SyncEpisodeRating" WHERE "userId" = owner),
    'Disconnected TMDB';

  -- Episodes and accounts take their baselines with them.
  INSERT INTO "SyncEpisodeRating" ("userId", provider, "episodeId", "local", "remote", direction)
  VALUES (owner, 'trakt', episode, 50, 50, 'IMPORT');
  DELETE FROM "Episode" WHERE id = episode;
  ASSERT NOT EXISTS (SELECT 1 FROM "SyncEpisodeRating" WHERE "userId" = owner), 'Episode removed';
  INSERT INTO "SyncListLink" (id, "userId", provider, "remoteId", direction)
  VALUES (gen_random_uuid(), owner, 'trakt', 'trakt-3', 'IMPORT');
  DELETE FROM "User" WHERE id = owner;
  ASSERT NOT EXISTS (SELECT 1 FROM "SyncListLink" WHERE "userId" = owner), 'Account deleted';
  DELETE FROM "Media" WHERE id = show;
  RAISE NOTICE 'Sync baseline checks passed.';
END $$;
ROLLBACK;
