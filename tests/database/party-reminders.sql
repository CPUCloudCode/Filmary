-- Local database verification for watch night reminders. Everything is rolled back.
BEGIN;
CREATE TEMP TABLE party_fixture (host uuid, yes uuid, maybe uuid, muted uuid, soon uuid, late uuid, fresh uuid);
GRANT SELECT ON party_fixture TO taleshelf_worker;
DO $$
DECLARE host uuid := gen_random_uuid(); yes uuid := gen_random_uuid(); maybe uuid := gen_random_uuid();
  muted uuid := gen_random_uuid(); media uuid := gen_random_uuid();
  soon uuid := gen_random_uuid(); late uuid := gen_random_uuid(); fresh uuid := gen_random_uuid();
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt", "notificationSettings") VALUES
    (host, 'https://test.invalid', host::text, 'pr_' || substr(replace(host::text, '-', ''), 1, 18), 'Host', now(), '{}'),
    (yes, 'https://test.invalid', yes::text, 'pr_' || substr(replace(yes::text, '-', ''), 1, 18), 'Yes', now(), '{}'),
    (maybe, 'https://test.invalid', maybe::text, 'pr_' || substr(replace(maybe::text, '-', ''), 1, 18), 'Maybe', now(), '{}'),
    (muted, 'https://test.invalid', muted::text, 'pr_' || substr(replace(muted::text, '-', ''), 1, 18), 'Muted', now(),
     '{"WATCH_PARTY":{"app":false,"email":false}}');
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region) VALUES
    (media, 'MOVIE', 'Party fixture', 'Party fixture', 'de-DE', 'DE');
  INSERT INTO "WatchParty" (id, "hostId", "mediaId", "startsAt", "createdAt", "updatedAt") VALUES
    -- Starts in 50 minutes, planned yesterday: reminded.
    (soon, host, media, now() + interval '50 minutes', now() - interval '1 day', now()),
    -- Starts in 3 hours: not yet.
    (late, host, media, now() + interval '3 hours', now() - interval '1 day', now()),
    -- Planned 10 minutes ago for in 30 minutes: no reminder.
    (fresh, host, media, now() + interval '30 minutes', now() - interval '10 minutes', now());
  INSERT INTO "WatchPartyGuest" ("partyId", "userId", response) VALUES
    (soon, yes, 'YES'), (soon, maybe, 'MAYBE'), (soon, muted, 'YES'),
    (late, yes, 'YES'), (fresh, yes, 'YES');
  INSERT INTO party_fixture VALUES (host, yes, maybe, muted, soon, late, fresh);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE first integer; second integer;
BEGIN
  IF has_table_privilege(current_user, '"WatchParty"', 'SELECT') OR
     has_table_privilege(current_user, '"Notification"', 'INSERT') THEN
    RAISE EXCEPTION 'Worker can access personal tables directly';
  END IF;
  first := taleshelf_party_reminders();
  second := taleshelf_party_reminders();
  IF second <> 0 THEN RAISE EXCEPTION 'Reminded twice: %', second; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE f party_fixture; got uuid[];
BEGIN
  SELECT * INTO STRICT f FROM party_fixture;
  SELECT array_agg("userId" ORDER BY "userId") INTO got FROM "Notification"
  WHERE type = 'WATCH_PARTY' AND "partyEvent" = 'REMINDER' AND "partyId" IN (f.soon, f.late, f.fresh);
  -- Host and the confirmed guest of the soon party only (maybe and muted get nothing).
  IF got <> (SELECT array_agg(x ORDER BY x) FROM unnest(ARRAY[f.host, f.yes]) x) THEN
    RAISE EXCEPTION 'Wrong reminders: %', got;
  END IF;
  IF (SELECT "remindedAt" FROM "WatchParty" WHERE id = f.late) IS NOT NULL
     OR (SELECT "remindedAt" FROM "WatchParty" WHERE id = f.fresh) IS NOT NULL THEN
    RAISE EXCEPTION 'Marked a party that was not due';
  END IF;
END $$;
ROLLBACK;
