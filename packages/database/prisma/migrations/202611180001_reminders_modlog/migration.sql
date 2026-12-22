-- 1) Watch night reminders: about an hour before the start, host and confirmed guests get a notice.
ALTER TABLE "WatchParty" ADD COLUMN "remindedAt" TIMESTAMPTZ(3);

/*
 * Reminders for watch nights starting within the next 65 minutes (worker only, every 10
 * minutes). Each party is reminded once; parties planned less than an hour ahead get none, and
 * a new start time (API) clears the mark. The WATCH_PARTY app setting is respected.
 */
CREATE FUNCTION taleshelf_party_reminders() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE created integer;
BEGIN
  WITH due AS (
    UPDATE public."WatchParty" p SET "remindedAt" = now()
    WHERE p."cancelledAt" IS NULL AND p."remindedAt" IS NULL
      AND p."startsAt" > now() AND p."startsAt" <= now() + interval '65 minutes'
      AND p."createdAt" < p."startsAt" - interval '65 minutes'
    RETURNING p.id, p."hostId", p."mediaId"
  ), people AS (
    SELECT d.id AS "partyId", d."hostId" AS "userId", d."mediaId" FROM due d
    UNION
    SELECT g."partyId", g."userId", d."mediaId"
    FROM public."WatchPartyGuest" g JOIN due d ON d.id = g."partyId"
    WHERE g.response = 'YES'
  )
  INSERT INTO public."Notification" ("id", "userId", "actorId", "type", "mediaId", "partyId", "partyEvent")
  SELECT gen_random_uuid(), p."userId", NULL, 'WATCH_PARTY', p."mediaId", p."partyId", 'REMINDER'
  FROM people p JOIN public."User" u ON u.id = p."userId"
  WHERE coalesce((u."notificationSettings" -> 'WATCH_PARTY' ->> 'app')::boolean, true);
  GET DIAGNOSTICS created = ROW_COUNT;
  RETURN created;
END $$;
REVOKE ALL ON FUNCTION taleshelf_party_reminders() FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_party_reminders() TO taleshelf_worker;

-- 2) Daily reminder also by e-mail: the function now returns the mails to send (address,
--    language and the series of the day); the worker renders and sends them.
DROP FUNCTION taleshelf_daily_digests();
CREATE FUNCTION taleshelf_daily_digests()
RETURNS TABLE ("email" varchar, "locale" varchar, "episodes" integer, "series" integer, "mediaIds" uuid[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT u.id AS "userId", u.timezone, (now() AT TIME ZONE u.timezone)::date AS "day",
           coalesce((u."notificationSettings" -> 'DAILY_EPISODES' ->> 'app')::boolean, false) AS "app",
           coalesce((u."notificationSettings" -> 'DAILY_EPISODES' ->> 'email')::boolean, false)
             AND u.email IS NOT NULL AS "mail",
           u.email AS "address", u.locale AS "language"
    FROM public."User" u
    WHERE (coalesce((u."notificationSettings" -> 'DAILY_EPISODES' ->> 'app')::boolean, false)
           OR (coalesce((u."notificationSettings" -> 'DAILY_EPISODES' ->> 'email')::boolean, false)
               AND u.email IS NOT NULL))
      AND extract(hour FROM now() AT TIME ZONE u.timezone) >= u."digestHour"
      AND NOT EXISTS (
        SELECT 1 FROM public."DailyDigestNotice" n
        WHERE n."userId" = u.id AND n."day" = (now() AT TIME ZONE u.timezone)::date)
  ), airing AS (
    SELECT d."userId", d."day", x."mediaId", x.id AS "episodeId",
           coalesce(x."airsAt", x."airDate"::timestamp AT TIME ZONE d.timezone) AS "at"
    FROM due d
    JOIN public."UserMediaEntry" w
      ON w."userId" = d."userId" AND NOT w."bingeWait"
     AND w.status IN ('PLANNING', 'WATCHING', 'REWATCHING', 'ON_HOLD')
     AND (w."snoozedUntil" IS NULL OR w."snoozedUntil" <= d."day")
    JOIN public."Episode" x ON x."mediaId" = w."mediaId"
    JOIN public."Season" s ON s.id = x."seasonId" AND s.number > 0
    WHERE (x."airDate" BETWEEN d."day" - 1 AND d."day" + 1
           OR x."airsAt" BETWEEN (d."day" - 1)::timestamp AND (d."day" + 2)::timestamp)
      AND CASE WHEN x."airsAt" IS NOT NULL
               THEN (x."airsAt" AT TIME ZONE d.timezone)::date = d."day"
               ELSE x."airDate" = d."day" END
  ), summary AS (
    SELECT d."userId", d."day",
           count(a."episodeId")::int AS "count",
           count(DISTINCT a."mediaId")::int AS "shows",
           array_agg(a."mediaId" ORDER BY a."at", a."mediaId")
             FILTER (WHERE a."mediaId" IS NOT NULL) AS "ids"
    FROM due d
    LEFT JOIN airing a ON a."userId" = d."userId"
    GROUP BY d."userId", d."day"
  ), fresh AS (
    INSERT INTO public."DailyDigestNotice" ("userId", "day", "episodes")
    SELECT "userId", "day", "count" FROM summary
    ON CONFLICT DO NOTHING
    RETURNING "userId", "day"
  ), notified AS (
    INSERT INTO public."Notification"
      ("id", "userId", "actorId", "type", "mediaId", "episodeCount", "seriesCount")
    SELECT gen_random_uuid(), s."userId", NULL, 'DAILY_EPISODES', s."ids"[1], s."count", s."shows"
    FROM fresh f
    JOIN summary s ON s."userId" = f."userId" AND s."day" = f."day"
    JOIN due d ON d."userId" = f."userId"
    WHERE s."count" > 0 AND d."app"
    RETURNING 1
  )
  SELECT d."address", d."language", s."count", s."shows", s."ids"
  FROM fresh f
  JOIN summary s ON s."userId" = f."userId" AND s."day" = f."day"
  JOIN due d ON d."userId" = f."userId"
  WHERE s."count" > 0 AND d."mail";
  DELETE FROM public."DailyDigestNotice" WHERE "day" < current_date - 7;
END $$;
REVOKE ALL ON FUNCTION taleshelf_daily_digests() FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_daily_digests() TO taleshelf_worker;

-- 3) Moderation log of communities, visible to their moderators.
CREATE TABLE "CommunityModLog" (
  "id" UUID NOT NULL PRIMARY KEY,
  "communityId" UUID NOT NULL REFERENCES "Community"("id") ON DELETE CASCADE,
  "actorId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
  "action" VARCHAR(40) NOT NULL,
  "targetUserId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
  "postId" UUID REFERENCES "CommunityPost"("id") ON DELETE SET NULL,
  "commentId" UUID REFERENCES "CommunityComment"("id") ON DELETE SET NULL,
  "detail" VARCHAR(200) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "CommunityModLog_communityId_createdAt_idx"
  ON "CommunityModLog" ("communityId", "createdAt" DESC);
CREATE INDEX "CommunityModLog_actorId_idx" ON "CommunityModLog" ("actorId");
CREATE INDEX "CommunityModLog_targetUserId_idx" ON "CommunityModLog" ("targetUserId");

-- Everything already recorded in the audit trail moves into the log (best effort by pattern).
INSERT INTO "CommunityModLog" ("id", "communityId", "actorId", "action", "targetUserId", "detail", "createdAt")
SELECT gen_random_uuid(), c.id, a."userId",
       CASE split_part(a.action, ':', 1)
         WHEN 'community.created' THEN 'created'
         WHEN 'community.image' THEN 'image'
         WHEN 'community.access' THEN 'access'
         WHEN 'community.role' THEN 'role'
         WHEN 'community.member.removed' THEN 'member_removed'
         WHEN 'community.request.accepted' THEN 'request_accepted'
         WHEN 'community.request.declined' THEN 'request_declined'
       END,
       CASE WHEN split_part(a.action, ':', 1) IN ('community.role', 'community.member.removed')
            THEN (SELECT u.id FROM "User" u WHERE u.username = split_part(a.action, ':', 3)) END,
       CASE split_part(a.action, ':', 1)
         WHEN 'community.access' THEN split_part(a.action, ':', 3)
         WHEN 'community.role' THEN split_part(a.action, ':', 4)
         ELSE '' END,
       a."createdAt"
FROM "AuditEvent" a
JOIN "Community" c ON c.slug = split_part(a.action, ':', 2)
WHERE split_part(a.action, ':', 1) IN ('community.created', 'community.image', 'community.access',
  'community.role', 'community.member.removed', 'community.request.accepted',
  'community.request.declined');

INSERT INTO "CommunityModLog" ("id", "communityId", "actorId", "action", "targetUserId", "postId", "createdAt")
SELECT gen_random_uuid(), p."communityId", a."userId",
       'post_' || split_part(split_part(a.action, ':', 1), '.', 3), p."authorId", p.id, a."createdAt"
FROM "AuditEvent" a
JOIN "CommunityPost" p ON p.id::text = split_part(a.action, ':', 2)
WHERE a.action LIKE 'community.post.%:%'
  AND split_part(split_part(a.action, ':', 1), '.', 3) IN ('pin', 'unpin', 'lock', 'unlock', 'remove', 'restore');

INSERT INTO "CommunityModLog" ("id", "communityId", "actorId", "action", "targetUserId", "postId", "commentId", "createdAt")
SELECT gen_random_uuid(), p."communityId", a."userId",
       'comment_' || split_part(split_part(a.action, ':', 1), '.', 3), k."authorId", p.id, k.id, a."createdAt"
FROM "AuditEvent" a
JOIN "CommunityComment" k ON k.id::text = split_part(a.action, ':', 2)
JOIN "CommunityPost" p ON p.id = k."postId"
WHERE a.action LIKE 'community.comment.%:%'
  AND split_part(split_part(a.action, ':', 1), '.', 3) IN ('remove', 'restore');
