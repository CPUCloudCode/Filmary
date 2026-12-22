-- Local database verification for "season complete" notices. Everything is rolled back.
BEGIN;
CREATE TEMP TABLE season_fixture (waiter uuid, plain uuid, muted uuid, seen uuid, media uuid,
  running uuid);
GRANT SELECT ON season_fixture TO taleshelf_worker;
DO $$
DECLARE waiter uuid := gen_random_uuid(); plain uuid := gen_random_uuid();
  muted uuid := gen_random_uuid(); seen uuid := gen_random_uuid();
  media uuid := gen_random_uuid(); running uuid := gen_random_uuid();
  done_season uuid := gen_random_uuid(); open_season uuid := gen_random_uuid();
  u uuid;
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt", timezone,
                      "notificationSettings") VALUES
    (waiter, 'https://test.invalid', waiter::text, 'sc_' || substr(replace(waiter::text, '-', ''), 1, 18), 'Waiter', now(), 'UTC', '{}'),
    (plain, 'https://test.invalid', plain::text, 'sc_' || substr(replace(plain::text, '-', ''), 1, 18), 'Plain', now(), 'UTC', '{}'),
    (muted, 'https://test.invalid', muted::text, 'sc_' || substr(replace(muted::text, '-', ''), 1, 18), 'Muted', now(), 'UTC',
     '{"SEASON_COMPLETE":{"app":false,"email":false}}'),
    (seen, 'https://test.invalid', seen::text, 'sc_' || substr(replace(seen::text, '-', ''), 1, 18), 'Seen', now(), 'UTC', '{}');
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region) VALUES
    (media, 'TV', 'Season fixture', 'Season fixture', 'de-DE', 'DE'),
    (running, 'TV', 'Running fixture', 'Running fixture', 'de-DE', 'DE');
  -- Season 1 of `media` finished three days ago; season 1 of `running` still airs next week.
  INSERT INTO "Season" (id, "mediaId", number, name, "episodeCount", "episodesImportedAt") VALUES
    (done_season, media, 1, 'S1', 3, now()),
    (open_season, running, 1, 'S1', 2, now());
  INSERT INTO "Episode" (id, "seasonId", "mediaId", number, title, "airDate") VALUES
    (gen_random_uuid(), done_season, media, 1, 'E1', current_date - 17),
    (gen_random_uuid(), done_season, media, 2, 'E2', current_date - 10),
    (gen_random_uuid(), done_season, media, 3, 'E3', current_date - 3),
    (gen_random_uuid(), open_season, running, 1, 'E1', current_date - 1),
    (gen_random_uuid(), open_season, running, 2, 'E2', current_date + 6);
  INSERT INTO "UserMediaEntry" (id, "userId", "mediaId", status, "bingeWait", "updatedAt") VALUES
    (gen_random_uuid(), waiter, media, 'PLANNING', true, now()),
    (gen_random_uuid(), waiter, running, 'WATCHING', true, now()),
    (gen_random_uuid(), plain, media, 'PLANNING', false, now()),
    (gen_random_uuid(), muted, media, 'PLANNING', true, now()),
    (gen_random_uuid(), seen, media, 'WATCHING', true, now());
  -- Someone who already watched the whole season gets nothing.
  INSERT INTO "EpisodeProgress" ("userId", "episodeId", "completedAt")
    SELECT seen, e.id, now() FROM "Episode" e WHERE e."seasonId" = done_season;
  INSERT INTO season_fixture VALUES (waiter, plain, muted, seen, media, running);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE created integer;
BEGIN
  IF has_table_privilege(current_user, '"UserMediaEntry"', 'SELECT') OR
     has_table_privilege(current_user, '"Notification"', 'INSERT') OR
     has_table_privilege(current_user, '"SeasonCompleteNotice"', 'INSERT') THEN
    RAISE EXCEPTION 'Worker can access personal tables directly';
  END IF;
  created := taleshelf_season_notices();
  IF created <> 1 THEN RAISE EXCEPTION 'Expected exactly one notice, got %', created; END IF;
  -- Each season is announced once.
  created := taleshelf_season_notices();
  IF created <> 0 THEN RAISE EXCEPTION 'Expected no repeated notice, got %', created; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE f season_fixture; n "Notification";
BEGIN
  SELECT * INTO STRICT f FROM season_fixture;
  SELECT * INTO STRICT n FROM "Notification" WHERE type = 'SEASON_COMPLETE'
    AND "userId" IN (f.waiter, f.plain, f.muted, f.seen);
  IF n."userId" <> f.waiter OR n."mediaId" <> f.media OR n."seasonNumber" <> 1
     OR n."actorId" IS NOT NULL THEN
    RAISE EXCEPTION 'Wrong notice: %', row_to_json(n);
  END IF;
END $$;
-- Waiting strategy: the running season holds its series back until the finale, the complete
-- one does not; people who do not wait are never held back.
DO $$
DECLARE f season_fixture; got record; total integer;
BEGIN
  SELECT * INTO STRICT f FROM season_fixture;
  SELECT count(*) INTO total FROM taleshelf_waiting_series(f.waiter, ARRAY[f.media, f.running], current_date);
  SELECT * INTO STRICT got FROM taleshelf_waiting_series(f.waiter, ARRAY[f.media, f.running], current_date);
  IF total <> 1 OR got."mediaId" <> f.running OR got."until" <> current_date + 6 THEN
    RAISE EXCEPTION 'Wrong waiting result: %', row_to_json(got);
  END IF;
  -- Once the finale aired, nothing waits any more.
  IF EXISTS (SELECT 1 FROM taleshelf_waiting_series(f.waiter, ARRAY[f.running], current_date + 6)) THEN
    RAISE EXCEPTION 'Series still waiting after its finale';
  END IF;
  IF EXISTS (SELECT 1 FROM taleshelf_waiting_series(f.plain, ARRAY[f.media, f.running], current_date)) THEN
    RAISE EXCEPTION 'Series held back without the waiting strategy';
  END IF;
END $$;
ROLLBACK;
