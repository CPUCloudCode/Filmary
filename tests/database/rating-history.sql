-- Local database verification for the own rating history trigger. Everything is rolled back.
-- now() is fixed within a transaction, so the 15-minute correction window is left by moving the
-- latest history row back in time.
BEGIN;
CREATE TEMP TABLE rh_fixture (owner uuid, media uuid, entry uuid);
GRANT SELECT ON rh_fixture TO taleshelf_app;
DO $$
DECLARE owner uuid := gen_random_uuid(); media uuid := gen_random_uuid(); entry uuid := gen_random_uuid();
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt") VALUES
    (owner, 'https://test.invalid', owner::text, 'rh_' || substr(replace(owner::text, '-', ''), 1, 18), 'Owner', now());
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region) VALUES
    (media, 'MOVIE', 'Rating fixture', 'Rating fixture', 'de-DE', 'DE');
  INSERT INTO rh_fixture VALUES (owner, media, entry);
END $$;

-- Everything below runs with the API's own rights.
SET LOCAL ROLE taleshelf_app;
DO $$
DECLARE f rh_fixture; n integer; r record;
BEGIN
  SELECT * INTO STRICT f FROM rh_fixture;
  -- 1) A new rated entry starts the history.
  INSERT INTO "UserMediaEntry" (id, "userId", "mediaId", status, rating, "updatedAt")
  VALUES (f.entry, f.owner, f.media, 'COMPLETED', 80, now());
  SELECT * INTO STRICT r FROM "RatingChange" WHERE "entryId" = f.entry;
  IF r.kind <> 'FIRST' OR r.rating <> 80 OR r.previous IS NOT NULL THEN
    RAISE EXCEPTION 'First rating wrong: %', r;
  END IF;

  -- 2) A quick second change is a correction of the first one.
  UPDATE "UserMediaEntry" SET rating = 70 WHERE id = f.entry;
  SELECT count(*) INTO n FROM "RatingChange" WHERE "entryId" = f.entry;
  IF n <> 1 THEN RAISE EXCEPTION 'Correction added a row: %', n; END IF;
  SELECT * INTO STRICT r FROM "RatingChange" WHERE "entryId" = f.entry;
  IF r.kind <> 'FIRST' OR r.rating <> 70 THEN RAISE EXCEPTION 'Correction wrong: %', r; END IF;

  -- 3) Later: a real change.
  UPDATE "RatingChange" SET "createdAt" = now() - interval '1 hour' WHERE "entryId" = f.entry;
  UPDATE "UserMediaEntry" SET rating = 60 WHERE id = f.entry;
  SELECT * INTO STRICT r FROM "RatingChange" WHERE "entryId" = f.entry ORDER BY "createdAt" DESC LIMIT 1;
  IF r.kind <> 'CHANGE' OR r.rating <> 60 OR r.previous <> 70 THEN
    RAISE EXCEPTION 'Change wrong: %', r;
  END IF;

  -- 4) After a real viewing the change counts as "after watching again"; back-filled ones do not.
  UPDATE "RatingChange" SET "createdAt" = now() - interval '30 minutes'
  WHERE "entryId" = f.entry AND kind = 'CHANGE';
  INSERT INTO "WatchEvent" (id, "userId", "mediaId", "watchedAt", "idempotencyKey", backfill)
  VALUES (gen_random_uuid(), f.owner, f.media, now(), 'rh-backfill', true);
  UPDATE "UserMediaEntry" SET rating = 65 WHERE id = f.entry;
  SELECT * INTO STRICT r FROM "RatingChange" WHERE "entryId" = f.entry ORDER BY "createdAt" DESC LIMIT 1;
  IF r.kind <> 'CHANGE' THEN RAISE EXCEPTION 'Back-filled viewing counted: %', r; END IF;
  UPDATE "RatingChange" SET "createdAt" = now() - interval '20 minutes' WHERE id = r.id;
  INSERT INTO "WatchEvent" (id, "userId", "mediaId", "watchedAt", "idempotencyKey")
  VALUES (gen_random_uuid(), f.owner, f.media, now(), 'rh-rewatch');
  UPDATE "UserMediaEntry" SET rating = 90 WHERE id = f.entry;
  SELECT * INTO STRICT r FROM "RatingChange" WHERE "entryId" = f.entry ORDER BY "createdAt" DESC LIMIT 1;
  IF r.kind <> 'AFTER_WATCH' OR r.previous <> 65 OR r.rating <> 90 THEN
    RAISE EXCEPTION 'Rewatch wrong: %', r;
  END IF;

  -- 5) Correcting straight back to the previous value leaves no trace.
  UPDATE "UserMediaEntry" SET rating = 65 WHERE id = f.entry;
  SELECT count(*) INTO n FROM "RatingChange" WHERE "entryId" = f.entry;
  IF n <> 3 THEN RAISE EXCEPTION 'Undone correction kept: %', n; END IF;

  -- 6) Other fields do not touch the history; removing the rating does.
  UPDATE "UserMediaEntry" SET notes = 'Notiz', status = 'COMPLETED' WHERE id = f.entry;
  SELECT count(*) INTO n FROM "RatingChange" WHERE "entryId" = f.entry;
  IF n <> 3 THEN RAISE EXCEPTION 'Unrelated update logged: %', n; END IF;
  UPDATE "RatingChange" SET "createdAt" = "createdAt" - interval '1 hour' WHERE "entryId" = f.entry;
  UPDATE "UserMediaEntry" SET rating = NULL WHERE id = f.entry;
  SELECT * INTO STRICT r FROM "RatingChange" WHERE "entryId" = f.entry ORDER BY "createdAt" DESC LIMIT 1;
  IF r.kind <> 'REMOVED' OR r.rating IS NOT NULL OR r.previous <> 65 THEN
    RAISE EXCEPTION 'Removal wrong: %', r;
  END IF;

  -- 7) Leaving the library takes the history with it.
  DELETE FROM "UserMediaEntry" WHERE id = f.entry;
  SELECT count(*) INTO n FROM "RatingChange" WHERE "userId" = f.owner;
  IF n <> 0 THEN RAISE EXCEPTION 'History outlived the entry: %', n; END IF;
END $$;
RESET ROLE;
ROLLBACK;
