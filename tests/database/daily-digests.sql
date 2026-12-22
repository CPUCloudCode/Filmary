-- Local database verification for the daily episode reminder. Everything is rolled back.
BEGIN;
CREATE TEMP TABLE digest_fixture (fan uuid, off uuid, quiet uuid, late uuid, shown uuid, mailer uuid);
CREATE TEMP TABLE digest_mails (email varchar, locale varchar, episodes integer, series integer, "mediaIds" uuid[]);
GRANT SELECT, INSERT ON digest_mails TO taleshelf_worker;
GRANT SELECT ON digest_fixture TO taleshelf_worker;
DO $$
DECLARE fan uuid := gen_random_uuid(); off uuid := gen_random_uuid(); mailer uuid := gen_random_uuid();
  quiet uuid := gen_random_uuid(); late uuid := gen_random_uuid();
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  d uuid := gen_random_uuid(); e uuid := gen_random_uuid();
  sa uuid := gen_random_uuid(); sa0 uuid := gen_random_uuid(); sb uuid := gen_random_uuid();
  sc uuid := gen_random_uuid(); sd uuid := gen_random_uuid(); se uuid := gen_random_uuid();
  today date := (now() AT TIME ZONE 'UTC')::date;
  on_settings jsonb := '{"DAILY_EPISODES":{"app":true,"email":false}}';
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt", timezone,
                      "notificationSettings", "digestHour") VALUES
    (fan, 'https://test.invalid', fan::text, 'dg_' || substr(replace(fan::text, '-', ''), 1, 18), 'Fan', now(), 'UTC', on_settings, 0),
    (off, 'https://test.invalid', off::text, 'dg_' || substr(replace(off::text, '-', ''), 1, 18), 'Off', now(), 'UTC', '{}', 0),
    (quiet, 'https://test.invalid', quiet::text, 'dg_' || substr(replace(quiet::text, '-', ''), 1, 18), 'Quiet', now(), 'UTC', on_settings, 0),
    (late, 'https://test.invalid', late::text, 'dg_' || substr(replace(late::text, '-', ''), 1, 18), 'Late', now(), 'UTC', on_settings, 23);
  -- E-mail only: no in-app notice, but one mail with the series of the day.
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt", timezone,
                      "notificationSettings", "digestHour", email, locale) VALUES
    (mailer, 'https://test.invalid', mailer::text, 'dg_' || substr(replace(mailer::text, '-', ''), 1, 18), 'Mailer', now(), 'UTC',
     '{"DAILY_EPISODES":{"app":false,"email":true}}', 0, 'mailer@example.test', 'en');
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region) VALUES
    (a, 'TV', 'Digest A', 'Digest A', 'de-DE', 'DE'),
    (b, 'TV', 'Digest B', 'Digest B', 'de-DE', 'DE'),
    (c, 'TV', 'Digest C', 'Digest C', 'de-DE', 'DE'),
    (d, 'TV', 'Digest D', 'Digest D', 'de-DE', 'DE'),
    (e, 'TV', 'Digest E', 'Digest E', 'de-DE', 'DE');
  INSERT INTO "Season" (id, "mediaId", number, name, "episodeCount") VALUES
    (sa, a, 1, 'S1', 4), (sa0, a, 0, 'Specials', 1), (sb, b, 2, 'S2', 2),
    (sc, c, 1, 'S1', 1), (sd, d, 1, 'S1', 1), (se, e, 1, 'S1', 1);
  INSERT INTO "Episode" (id, "seasonId", "mediaId", number, title, "airDate", "airsAt") VALUES
    -- A: two episodes today (date only), one tomorrow, one special today (not counted).
    (gen_random_uuid(), sa, a, 1, 'A1', today, NULL),
    (gen_random_uuid(), sa, a, 2, 'A2', today, NULL),
    (gen_random_uuid(), sa, a, 3, 'A3', today + 1, NULL),
    (gen_random_uuid(), sa0, a, 1, 'A0', today, NULL),
    -- B: the exact time decides: today noon counts, yesterday 23:00 does not (even though the
    -- TMDB date says today).
    (gen_random_uuid(), sb, b, 1, 'B1', today - 1, today::timestamp AT TIME ZONE 'UTC' + interval '12 hours'),
    (gen_random_uuid(), sb, b, 2, 'B2', today, today::timestamp AT TIME ZONE 'UTC' - interval '1 hour'),
    (gen_random_uuid(), sc, c, 1, 'C1', today, NULL),
    (gen_random_uuid(), sd, d, 1, 'D1', today, NULL),
    (gen_random_uuid(), se, e, 1, 'E1', today, NULL);
  INSERT INTO "UserMediaEntry" (id, "userId", "mediaId", status, "bingeWait", "snoozedUntil", "updatedAt") VALUES
    (gen_random_uuid(), fan, a, 'WATCHING', false, NULL, now()),
    (gen_random_uuid(), fan, b, 'PLANNING', false, NULL, now()),
    -- Snoozed, waiting for the season and finished series stay out.
    (gen_random_uuid(), fan, c, 'WATCHING', false, today + 5, now()),
    (gen_random_uuid(), fan, d, 'WATCHING', true, NULL, now()),
    (gen_random_uuid(), fan, e, 'COMPLETED', false, NULL, now()),
    (gen_random_uuid(), off, a, 'WATCHING', false, NULL, now()),
    (gen_random_uuid(), late, a, 'WATCHING', false, NULL, now()),
    (gen_random_uuid(), mailer, a, 'WATCHING', false, NULL, now());
  INSERT INTO digest_fixture VALUES (fan, off, quiet, late, NULL, mailer);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE second integer;
BEGIN
  IF has_table_privilege(current_user, '"UserMediaEntry"', 'SELECT') OR
     has_table_privilege(current_user, '"Notification"', 'INSERT') OR
     has_table_privilege(current_user, '"DailyDigestNotice"', 'INSERT') THEN
    RAISE EXCEPTION 'Worker can access personal tables directly';
  END IF;
  INSERT INTO digest_mails SELECT * FROM taleshelf_daily_digests();
  SELECT count(*) INTO second FROM taleshelf_daily_digests();
  IF second <> 0 THEN RAISE EXCEPTION 'Expected no second mail run, got %', second; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE f digest_fixture; n "Notification"; late_count integer;
BEGIN
  SELECT * INTO STRICT f FROM digest_fixture;
  SELECT * INTO STRICT n FROM "Notification" WHERE type = 'DAILY_EPISODES' AND "userId" = f.fan;
  IF n."episodeCount" <> 3 OR n."seriesCount" <> 2 OR n."actorId" IS NOT NULL
     OR n."mediaId" IS NULL THEN
    RAISE EXCEPTION 'Wrong reminder: %', row_to_json(n);
  END IF;
  IF EXISTS (SELECT 1 FROM "Notification" WHERE "userId" IN (f.off, f.quiet, f.mailer)) THEN
    RAISE EXCEPTION 'In-app reminder for someone switched off, mail-only or without episodes';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM digest_mails WHERE email = 'mailer@example.test' AND locale = 'en'
                 AND episodes = 2 AND series = 1) THEN
    RAISE EXCEPTION 'Mail for the e-mail-only person missing: %', (SELECT json_agg(m) FROM digest_mails m);
  END IF;
  IF EXISTS (SELECT 1 FROM digest_mails WHERE email IS NULL) THEN
    RAISE EXCEPTION 'Mail without address';
  END IF;
  -- Days without episodes are evaluated once, but stay silent.
  IF NOT EXISTS (SELECT 1 FROM "DailyDigestNotice" WHERE "userId" = f.quiet AND episodes = 0) THEN
    RAISE EXCEPTION 'Quiet day was not recorded';
  END IF;
  -- Before the chosen hour nothing is sent (skipped in the last hour of the UTC day).
  SELECT count(*) INTO late_count FROM "Notification" WHERE "userId" = f.late;
  IF extract(hour FROM now() AT TIME ZONE 'UTC') < 23 AND late_count <> 0 THEN
    RAISE EXCEPTION 'Reminder sent before the chosen hour';
  END IF;
END $$;
ROLLBACK;
