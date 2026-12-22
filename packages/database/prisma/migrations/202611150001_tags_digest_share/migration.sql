-- Own library tags: private labels on library entries (max. 10 per title, owner only).
ALTER TABLE "UserMediaEntry"
  ADD COLUMN "tags" VARCHAR(32)[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "UserMediaEntry_tags_check" CHECK (cardinality("tags") <= 10);
CREATE INDEX "UserMediaEntry_tags_idx" ON "UserMediaEntry" USING GIN ("tags");

-- Daily reminder: one bundled notice per day about episodes of own series airing that day.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'DAILY_EPISODES';
ALTER TABLE "User"
  ADD COLUMN "digestHour" SMALLINT NOT NULL DEFAULT 8,
  ADD CONSTRAINT "User_digestHour_check" CHECK ("digestHour" BETWEEN 0 AND 23);
ALTER TABLE "Notification"
  ADD COLUMN "episodeCount" INTEGER,
  ADD COLUMN "seriesCount" INTEGER;

-- One evaluation per person and local day (also on days without episodes), so the reminder
-- arrives once at the chosen hour and later data refreshes never send a second one.
CREATE TABLE "DailyDigestNotice" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "day" DATE NOT NULL,
  "episodes" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  PRIMARY KEY ("userId", "day")
);

/*
 * Daily episode reminders (worker only). For people who switched the reminder on and whose
 * local hour reached their chosen hour: regular episodes of own open series (planned, watching,
 * rewatching, paused) airing on the local day. Snoozed series and series marked "wait for the
 * season" are left out, exactly like in the watchlist. Exact air times (TVmaze) decide the local
 * day; otherwise the TMDB air date counts. No notice on days without episodes.
 */
CREATE FUNCTION taleshelf_daily_digests() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE created integer;
BEGIN
  WITH due AS (
    SELECT u.id AS "userId", u.timezone, (now() AT TIME ZONE u.timezone)::date AS "day"
    FROM public."User" u
    WHERE coalesce((u."notificationSettings" -> 'DAILY_EPISODES' ->> 'app')::boolean, false)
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
           count(a."episodeId")::int AS "episodes",
           count(DISTINCT a."mediaId")::int AS "series",
           (array_agg(a."mediaId" ORDER BY a."at", a."mediaId")
              FILTER (WHERE a."mediaId" IS NOT NULL))[1] AS "mediaId"
    FROM due d
    LEFT JOIN airing a ON a."userId" = d."userId"
    GROUP BY d."userId", d."day"
  ), fresh AS (
    INSERT INTO public."DailyDigestNotice" ("userId", "day", "episodes")
    SELECT "userId", "day", "episodes" FROM summary
    ON CONFLICT DO NOTHING
    RETURNING "userId", "day"
  )
  INSERT INTO public."Notification"
    ("id", "userId", "actorId", "type", "mediaId", "episodeCount", "seriesCount")
  SELECT gen_random_uuid(), s."userId", NULL, 'DAILY_EPISODES', s."mediaId", s."episodes",
         s."series"
  FROM fresh f JOIN summary s ON s."userId" = f."userId" AND s."day" = f."day"
  WHERE s."episodes" > 0;
  GET DIAGNOSTICS created = ROW_COUNT;
  -- Evaluations older than a week are no longer needed.
  DELETE FROM public."DailyDigestNotice" WHERE "day" < current_date - 7;
  RETURN created;
END $$;
REVOKE ALL ON FUNCTION taleshelf_daily_digests() FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_daily_digests() TO taleshelf_worker;

-- Shareable year in review: one revocable, unguessable link per person and year (opt-in).
CREATE TABLE "YearReviewShare" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "year" INTEGER NOT NULL CHECK ("year" BETWEEN 1900 AND 2100),
  "token" VARCHAR(43) NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  UNIQUE ("userId", "year")
);
