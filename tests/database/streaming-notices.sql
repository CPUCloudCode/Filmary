-- Local database verification for "now in your subscription". Everything is rolled back.
BEGIN;
CREATE TEMP TABLE notice_fixture (owner_id uuid, muted_id uuid, had_id uuid, ended_id uuid,
  done_id uuid, media_id uuid);
GRANT SELECT ON notice_fixture TO taleshelf_worker;
DO $$
DECLARE owner_id uuid := gen_random_uuid(); muted_id uuid := gen_random_uuid();
  had_id uuid := gen_random_uuid(); ended_id uuid := gen_random_uuid();
  done_id uuid := gen_random_uuid(); media_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "streamingRegion", "updatedAt",
                      "notificationSettings") VALUES
    (owner_id, 'https://test.invalid', owner_id::text, 'sn_' || substr(replace(owner_id::text, '-', ''), 1, 18), 'Owner', 'DE', now(), '{}'),
    (muted_id, 'https://test.invalid', muted_id::text, 'sn_' || substr(replace(muted_id::text, '-', ''), 1, 18), 'Muted', 'DE', now(),
     '{"NOW_STREAMING":{"app":false,"email":false}}'),
    (had_id, 'https://test.invalid', had_id::text, 'sn_' || substr(replace(had_id::text, '-', ''), 1, 18), 'Had it', 'DE', now(), '{}'),
    (ended_id, 'https://test.invalid', ended_id::text, 'sn_' || substr(replace(ended_id::text, '-', ''), 1, 18), 'Ended', NULL, now(), '{}'),
    (done_id, 'https://test.invalid', done_id::text, 'sn_' || substr(replace(done_id::text, '-', ''), 1, 18), 'Done', 'DE', now(), '{}');
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region, "watchProviders")
    VALUES (media_id, 'TV', 'Notice fixture', 'Notice fixture', 'de-DE', 'DE',
            '{"DE":{"s":[990001],"t":[]}}');
  INSERT INTO "UserMediaEntry" (id, "userId", "mediaId", status, "updatedAt") VALUES
    (gen_random_uuid(), owner_id, media_id, 'PLANNING', now()),
    (gen_random_uuid(), muted_id, media_id, 'PLANNING', now()),
    (gen_random_uuid(), had_id, media_id, 'ON_HOLD', now()),
    (gen_random_uuid(), ended_id, media_id, 'WATCHING', now()),
    (gen_random_uuid(), done_id, media_id, 'COMPLETED', now());
  INSERT INTO "StreamingSubscription" ("userId", "providerId", name, "endsOn") VALUES
    (owner_id, 990002, 'Fixture Plus', NULL),
    (muted_id, 990002, 'Fixture Plus', NULL),
    (had_id, 990002, 'Fixture Plus', NULL),
    (had_id, 990001, 'Fixture One', NULL),
    (ended_id, 990002, 'Fixture Plus', current_date - 2),
    (done_id, 990002, 'Fixture Plus', NULL);
  INSERT INTO notice_fixture VALUES (owner_id, muted_id, had_id, ended_id, done_id, media_id);
  -- A new subscription offer in DE is queued once; the first snapshot was the baseline.
  UPDATE "Media" SET "watchProviders" = '{"DE":{"s":[990001,990002],"t":[]},"US":{"s":[990002],"t":[]}}'
    WHERE id = media_id;
  IF (SELECT count(*) FROM "AvailabilityChange" WHERE "mediaId" = media_id) <> 2 THEN
    RAISE EXCEPTION 'Expected DE and US changes in the queue';
  END IF;
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE created integer;
BEGIN
  IF has_table_privilege(current_user, '"UserMediaEntry"', 'SELECT') OR
     has_table_privilege(current_user, '"StreamingSubscription"', 'SELECT') OR
     has_table_privilege(current_user, '"Notification"', 'INSERT') THEN
    RAISE EXCEPTION 'Worker can access personal tables directly';
  END IF;
  -- Default region DE applies to the account without a confirmed country (ended_id).
  created := taleshelf_streaming_notices('DE');
  IF created <> 1 THEN RAISE EXCEPTION 'Expected exactly one notice, got %', created; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE f notice_fixture; n "Notification";
BEGIN
  SELECT * INTO STRICT f FROM notice_fixture;
  SELECT * INTO STRICT n FROM "Notification" WHERE "userId" = f.owner_id;
  IF n.type <> 'NOW_STREAMING' OR n."actorId" IS NOT NULL OR n."mediaId" <> f.media_id
     OR n."providerId" <> 990002 OR n."providerName" <> 'Fixture Plus' THEN
    RAISE EXCEPTION 'Notice content is wrong';
  END IF;
  IF EXISTS (SELECT 1 FROM "Notification"
             WHERE "userId" IN (f.muted_id, f.had_id, f.ended_id, f.done_id)) THEN
    RAISE EXCEPTION 'Muted, already available, ended or completed accounts were notified';
  END IF;
  IF EXISTS (SELECT 1 FROM "AvailabilityChange" WHERE "mediaId" = f.media_id) THEN
    RAISE EXCEPTION 'Queue was not drained';
  END IF;
  -- Leaving and returning within 30 days does not notify twice.
  UPDATE "Media" SET "watchProviders" = '{"DE":{"s":[990001],"t":[]}}' WHERE id = f.media_id;
  UPDATE "Media" SET "watchProviders" = '{"DE":{"s":[990001,990002],"t":[]}}' WHERE id = f.media_id;
  IF taleshelf_streaming_notices('DE') <> 0 THEN RAISE EXCEPTION 'Duplicate notice'; END IF;
  -- Untracked titles never fill the queue.
  DELETE FROM "UserMediaEntry" WHERE "mediaId" = f.media_id;
  UPDATE "Media" SET "watchProviders" = '{"DE":{"s":[990003],"t":[]}}' WHERE id = f.media_id;
  IF EXISTS (SELECT 1 FROM "AvailabilityChange" WHERE "mediaId" = f.media_id) THEN
    RAISE EXCEPTION 'Untracked title was queued';
  END IF;
END $$;
ROLLBACK;
