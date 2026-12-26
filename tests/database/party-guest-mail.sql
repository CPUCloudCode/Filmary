-- Local database verification for link guests' mails. Everything is rolled back.
BEGIN;
CREATE TEMP TABLE guest_fixture (party uuid, cancelled uuid, confirmed uuid, pending uuid, declined uuid, gone uuid, starts timestamptz);
GRANT SELECT ON guest_fixture TO taleshelf_worker;
DO $$
DECLARE host uuid := gen_random_uuid(); media uuid := gen_random_uuid();
  party uuid := gen_random_uuid(); cancelled uuid := gen_random_uuid(); old uuid := gen_random_uuid();
  confirmed uuid := gen_random_uuid(); pending uuid := gen_random_uuid(); declined uuid := gen_random_uuid();
  gone uuid := gen_random_uuid(); late uuid := gen_random_uuid();
  starts timestamptz := date_trunc('minute', now() + interval '2 days');
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt", "notificationSettings") VALUES
    (host, 'https://test.invalid', host::text, 'pg_' || substr(replace(host::text, '-', ''), 1, 18), 'Host', now(), '{}');
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region) VALUES
    (media, 'MOVIE', 'Guest mail fixture', 'Guest mail fixture', 'de-DE', 'DE');
  -- "kind" is also a column of the party: the function must not mix the two up.
  INSERT INTO "WatchParty" (id, "hostId", "mediaId", "startsAt", kind, "createdAt", "updatedAt", "cancelledAt") VALUES
    (party, host, media, starts, 'CINEMA', now(), now(), NULL),
    (cancelled, host, media, starts, 'HOME', now(), now(), now()),
    (old, host, media, now() - interval '2 days', 'HOME', now() - interval '5 days', now(), NULL);
  INSERT INTO "WatchPartyInvitee" (id, "partyId", name, "tokenHash", response, email, "emailConfirmedAt", "emailLink") VALUES
    (confirmed, party, 'Lea', repeat('a', 64), 'YES', 'lea@example.org', now(), 'sealed'),
    (pending, party, 'Tom', repeat('b', 64), 'PENDING', 'tom@example.org', NULL, 'sealed'),
    (declined, party, 'Ida', repeat('c', 64), 'NO', 'ida@example.org', now(), 'sealed'),
    (gone, cancelled, 'Max', repeat('d', 64), 'YES', 'max@example.org', now(), 'sealed'),
    (late, old, 'Eva', repeat('e', 64), 'YES', 'eva@example.org', now(), 'sealed');
  -- Payers' notes on how to pay them back: one night long over, one recent.
  UPDATE "WatchParty" SET "startsAt" = now() - interval '181 days' WHERE id = old;
  INSERT INTO "WatchPartyPayer" ("partyId", "userId", note) VALUES
    (party, host, 'upcoming note'), (old, host, 'old note');
  INSERT INTO guest_fixture VALUES (party, cancelled, confirmed, pending, declined, gone, starts);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE f guest_fixture;
BEGIN
  IF has_table_privilege(current_user, '"WatchPartyInvitee"', 'SELECT') THEN
    RAISE EXCEPTION 'Worker can read link guests directly';
  END IF;
  SELECT * INTO STRICT f FROM guest_fixture;
  -- Confirmation only while unconfirmed; the address must match.
  IF NOT taleshelf_party_guest_mail(f.pending, 'tom@example.org', 'CONFIRM', NULL) THEN
    RAISE EXCEPTION 'Confirmation not delivered';
  END IF;
  IF taleshelf_party_guest_mail(f.pending, 'other@example.org', 'CONFIRM', NULL)
     OR taleshelf_party_guest_mail(f.confirmed, 'lea@example.org', 'CONFIRM', NULL) THEN
    RAISE EXCEPTION 'Confirmation to the wrong address or twice';
  END IF;
  -- Changes and reminders only to confirmed guests who have not declined.
  IF NOT taleshelf_party_guest_mail(f.confirmed, 'lea@example.org', 'CHANGED', NULL)
     OR NOT taleshelf_party_guest_mail(f.confirmed, 'lea@example.org', 'REMINDER', f.starts) THEN
    RAISE EXCEPTION 'Change or reminder not delivered';
  END IF;
  IF taleshelf_party_guest_mail(f.pending, 'tom@example.org', 'CHANGED', NULL)
     OR taleshelf_party_guest_mail(f.declined, 'ida@example.org', 'REMINDER', f.starts) THEN
    RAISE EXCEPTION 'Mail to an unconfirmed or declined guest';
  END IF;
  -- A reminder queued for another start time is dropped.
  IF taleshelf_party_guest_mail(f.confirmed, 'lea@example.org', 'REMINDER', f.starts + interval '1 hour') THEN
    RAISE EXCEPTION 'Stale reminder delivered';
  END IF;
  -- Cancellations only for called-off nights, and nothing else for them.
  IF NOT taleshelf_party_guest_mail(f.gone, 'max@example.org', 'CANCELLED', NULL)
     OR taleshelf_party_guest_mail(f.gone, 'max@example.org', 'REMINDER', f.starts)
     OR taleshelf_party_guest_mail(f.confirmed, 'lea@example.org', 'CANCELLED', NULL) THEN
    RAISE EXCEPTION 'Wrong cancellation handling';
  END IF;
  IF taleshelf_party_guest_mail(f.confirmed, 'lea@example.org', 'SOMETHING', NULL) THEN
    RAISE EXCEPTION 'Unknown kind delivered';
  END IF;
  IF taleshelf_party_guest_mail_cleanup() < 1 THEN
    RAISE EXCEPTION 'Old addresses not cleared';
  END IF;
END $$;
RESET ROLE;
DO $$
DECLARE f guest_fixture;
BEGIN
  SELECT * INTO STRICT f FROM guest_fixture;
  -- The cancelled night (a day ago) keeps its address until the day is over; the past one is cleared.
  IF EXISTS (SELECT 1 FROM "WatchPartyInvitee" WHERE name = 'Eva' AND email IS NOT NULL) THEN
    RAISE EXCEPTION 'Past night kept its address';
  END IF;
  IF (SELECT email FROM "WatchPartyInvitee" WHERE id = f.confirmed) IS NULL THEN
    RAISE EXCEPTION 'Upcoming night lost its address';
  END IF;
  IF EXISTS (SELECT 1 FROM "WatchPartyPayer" WHERE note = 'old note')
     OR NOT EXISTS (SELECT 1 FROM "WatchPartyPayer" WHERE note = 'upcoming note') THEN
    RAISE EXCEPTION 'Wrong payment note cleared';
  END IF;
END $$;
ROLLBACK;
