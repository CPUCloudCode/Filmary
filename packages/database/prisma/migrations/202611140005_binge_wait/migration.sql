-- Waiting strategy: watch a series only once the current season has fully aired.
ALTER TABLE "UserMediaEntry" ADD COLUMN "bingeWait" BOOLEAN NOT NULL DEFAULT false;

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SEASON_COMPLETE';
ALTER TABLE "Notification" ADD COLUMN "seasonNumber" INTEGER;

-- One notice per person and season, even if the season data is refreshed again.
CREATE TABLE "SeasonCompleteNotice" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "seasonId" UUID NOT NULL REFERENCES "Season"("id") ON DELETE CASCADE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  PRIMARY KEY ("userId", "seasonId")
);
CREATE INDEX "SeasonCompleteNotice_seasonId_idx" ON "SeasonCompleteNotice" ("seasonId");

/*
 * "Season complete" notices for people waiting on a series (worker only). A regular season is
 * complete once TMDB knows its episode count, all episodes are imported and dated and the last
 * one aired (in the person's time zone) within the last 14 days. Only seasons the person has
 * not fully watched count, the app setting is respected and each season is announced once.
 */
CREATE FUNCTION taleshelf_season_notices() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE created integer;
BEGIN
  WITH complete AS (
    SELECT s.id AS "seasonId", s."mediaId", s.number, max(e."airDate") AS "finale"
    FROM public."Season" s
    JOIN public."Episode" e ON e."seasonId" = s.id
    WHERE s.number > 0 AND s."episodeCount" IS NOT NULL
    GROUP BY s.id
    HAVING count(*) >= s."episodeCount" AND bool_and(e."airDate" IS NOT NULL)
       AND max(e."airDate") > current_date - 15
  ), candidates AS (
    SELECT e."userId", c."seasonId", c."mediaId", c.number
    FROM complete c
    JOIN public."UserMediaEntry" e
      ON e."mediaId" = c."mediaId" AND e."bingeWait"
     AND e.status IN ('PLANNING', 'WATCHING', 'REWATCHING', 'ON_HOLD')
    JOIN public."User" u ON u.id = e."userId"
    WHERE c."finale" <= (now() AT TIME ZONE u.timezone)::date
      AND c."finale" > (now() AT TIME ZONE u.timezone)::date - 14
      AND coalesce((u."notificationSettings" -> 'SEASON_COMPLETE' ->> 'app')::boolean, true)
      AND EXISTS (
        SELECT 1 FROM public."Episode" x
        WHERE x."seasonId" = c."seasonId"
          AND NOT EXISTS (
            SELECT 1 FROM public."EpisodeProgress" p
            WHERE p."episodeId" = x.id AND p."userId" = e."userId"))
  ), fresh AS (
    INSERT INTO public."SeasonCompleteNotice" ("userId", "seasonId")
    SELECT "userId", "seasonId" FROM candidates
    ON CONFLICT DO NOTHING
    RETURNING "userId", "seasonId"
  )
  INSERT INTO public."Notification" ("id", "userId", "actorId", "type", "mediaId", "seasonNumber")
  SELECT gen_random_uuid(), c."userId", NULL, 'SEASON_COMPLETE', c."mediaId", c.number
  FROM fresh f JOIN candidates c ON c."userId" = f."userId" AND c."seasonId" = f."seasonId";
  GET DIAGNOSTICS created = ROW_COUNT;
  RETURN created;
END $$;
REVOKE ALL ON FUNCTION taleshelf_season_notices() FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_season_notices() TO taleshelf_worker;

/*
 * Waiting strategy (API, invoker rights): own series marked "wait for the season" whose next
 * season to watch (first regular season with unseen or missing episodes) has not fully aired
 * by `today`. `until` is the day its last episode airs when all episodes are known and dated.
 * Seasons without imported episodes are unknown and never hold a series back.
 */
CREATE FUNCTION taleshelf_waiting_series(owner uuid, media_ids uuid[], today date)
RETURNS TABLE ("mediaId" uuid, "until" date)
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  WITH target AS (
    SELECT DISTINCT ON (s."mediaId") s."mediaId", s.id, s."episodeCount"
    FROM public."Season" s
    JOIN public."UserMediaEntry" w
      ON w."mediaId" = s."mediaId" AND w."userId" = owner AND w."bingeWait"
    WHERE s."mediaId" = ANY (media_ids) AND s.number > 0
      AND (
        (SELECT count(*) FROM public."Episode" x WHERE x."seasonId" = s.id)
          < coalesce(s."episodeCount", 0)
        OR EXISTS (
          SELECT 1 FROM public."Episode" x
          WHERE x."seasonId" = s.id
            AND NOT EXISTS (
              SELECT 1 FROM public."EpisodeProgress" p
              WHERE p."episodeId" = x.id AND p."userId" = owner)))
    ORDER BY s."mediaId", s.number
  )
  SELECT t."mediaId",
         CASE WHEN count(x.id) >= coalesce(t."episodeCount", 0)
               AND bool_and(x."airDate" IS NOT NULL) THEN max(x."airDate") END
  FROM target t
  LEFT JOIN public."Episode" x ON x."seasonId" = t.id
  GROUP BY t."mediaId", t."episodeCount"
  HAVING count(x.id) > 0 AND (
    count(x.id) < coalesce(t."episodeCount", 0)
    OR bool_or(x."airDate" IS NULL OR x."airDate" > today))
$$;
REVOKE ALL ON FUNCTION taleshelf_waiting_series(uuid, uuid[], date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION taleshelf_waiting_series(uuid, uuid[], date) TO taleshelf_app;
