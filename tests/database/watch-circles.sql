-- Local database verification for watch circles. Everything is rolled back.
BEGIN;
DO $$
DECLARE owner uuid := gen_random_uuid(); admin uuid := gen_random_uuid(); member uuid := gen_random_uuid();
  invited uuid := gen_random_uuid(); media uuid := gen_random_uuid(); circle uuid := gen_random_uuid();
  candidate uuid := gen_random_uuid(); successor uuid;
BEGIN
  INSERT INTO "User" (id, issuer, subject, username, "displayName", "updatedAt", "notificationSettings")
  SELECT id, 'https://test.invalid', id::text, 'wc_' || substr(replace(id::text, '-', ''), 1, 18), 'Circle', now(), '{}'
  FROM unnest(ARRAY[owner, admin, member, invited]) id;
  INSERT INTO "Media" (id, type, title, "originalTitle", language, region) VALUES
    (media, 'MOVIE', 'Circle fixture', 'Circle fixture', 'de-DE', 'DE');
  INSERT INTO "WatchCircle" (id, name, "updatedAt") VALUES (circle, 'Freitagskreis', now());
  INSERT INTO "WatchCircleMember" ("circleId", "userId", role, "joinedAt") VALUES
    (circle, owner, 'OWNER', now() - interval '3 days'),
    (circle, member, 'MEMBER', now() - interval '2 days'),
    (circle, admin, 'ADMIN', now() - interval '1 day'),
    (circle, invited, 'MEMBER', NULL);
  INSERT INTO "WatchCircleCandidate" (id, "circleId", "mediaId", "addedById") VALUES (candidate, circle, media, owner);
  INSERT INTO "WatchCircleVote" ("candidateId", "userId", vote, "updatedAt") VALUES
    (candidate, owner, 'YES', now()), (candidate, member, 'NO', now()), (candidate, admin, 'MAYBE', now());

  -- A second owner and an unjoined owner are refused.
  BEGIN
    UPDATE "WatchCircleMember" SET role = 'OWNER' WHERE "circleId" = circle AND "userId" = admin;
    RAISE EXCEPTION 'Second owner accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    UPDATE "WatchCircleMember" SET role = 'OWNER' WHERE "circleId" = circle AND "userId" = invited;
    RAISE EXCEPTION 'Unjoined owner accepted';
  EXCEPTION WHEN check_violation OR unique_violation THEN NULL;
  END;

  -- A member leaves: their vote goes with them.
  DELETE FROM "WatchCircleMember" WHERE "circleId" = circle AND "userId" = member;
  IF EXISTS (SELECT 1 FROM "WatchCircleVote" WHERE "userId" = member) THEN
    RAISE EXCEPTION 'Vote of a removed member kept';
  END IF;
  -- The owner leaves: the admin (not the earlier member, not the invitee) takes over.
  DELETE FROM "WatchCircleMember" WHERE "circleId" = circle AND "userId" = owner;
  SELECT "userId" INTO successor FROM "WatchCircleMember" WHERE "circleId" = circle AND role = 'OWNER';
  IF successor IS DISTINCT FROM admin THEN RAISE EXCEPTION 'Wrong successor: %', successor; END IF;
  -- The proposal stays after its author left.
  IF NOT EXISTS (SELECT 1 FROM "WatchCircleCandidate" WHERE id = candidate) THEN
    RAISE EXCEPTION 'Proposal removed with its author';
  END IF;
  -- The last joined member deletes the account: the circle (and the open invitation) are gone.
  DELETE FROM "User" WHERE id = admin;
  IF EXISTS (SELECT 1 FROM "WatchCircle" WHERE id = circle)
     OR EXISTS (SELECT 1 FROM "WatchCircleMember" WHERE "circleId" = circle) THEN
    RAISE EXCEPTION 'Circle without members kept';
  END IF;
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$ BEGIN
  IF has_table_privilege(current_user, '"WatchCircleVote"', 'SELECT')
     OR has_table_privilege(current_user, '"WatchCircleMember"', 'SELECT') THEN
    RAISE EXCEPTION 'Worker can read watch circles';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
