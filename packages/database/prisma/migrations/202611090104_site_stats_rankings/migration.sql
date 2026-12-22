-- Precomputed analytical tables for Site-Stats and public User Rankings.
-- Populated initially on worker start (or first read) and refreshed nightly at 02:00 UTC.
-- The worker never gets direct SELECT on personal tables; it reads only the aggregate views below.

CREATE TABLE "SiteStatsSnapshot" (
  "id" VARCHAR(16) NOT NULL DEFAULT 'global',
  "usersTotal" INTEGER NOT NULL,
  "users30d" INTEGER NOT NULL,
  "publicUsers" INTEGER NOT NULL,
  "mediaTotal" INTEGER NOT NULL,
  "moviesCatalog" INTEGER NOT NULL,
  "showsCatalog" INTEGER NOT NULL,
  "episodesCatalog" INTEGER NOT NULL,
  "entriesTotal" INTEGER NOT NULL,
  "entries30d" INTEGER NOT NULL,
  "movieEntries" INTEGER NOT NULL,
  "tvEntries" INTEGER NOT NULL,
  "favoritesTotal" INTEGER NOT NULL,
  "movieViewsTotal" INTEGER NOT NULL,
  "episodeViewsTotal" INTEGER NOT NULL,
  "views30d" INTEGER NOT NULL,
  "watchMinutesTotal" INTEGER NOT NULL,
  "movieMinutesTotal" INTEGER NOT NULL,
  "tvMinutesTotal" INTEGER NOT NULL,
  "watchMinutes30d" INTEGER NOT NULL,
  "ratingsTotal" INTEGER NOT NULL,
  "meanScore" DOUBLE PRECISION,
  "reviewsTotal" INTEGER NOT NULL,
  "reviews30d" INTEGER NOT NULL,
  "listsTotal" INTEGER NOT NULL,
  "postsTotal" INTEGER NOT NULL,
  "commentsTotal" INTEGER NOT NULL,
  "scores" JSONB NOT NULL DEFAULT '[]',
  "statuses" JSONB NOT NULL DEFAULT '[]',
  "genres" JSONB NOT NULL DEFAULT '[]',
  "daily" JSONB NOT NULL DEFAULT '[]',
  "monthly" JSONB NOT NULL DEFAULT '[]',
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "SiteStatsSnapshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SiteStatsSnapshot_nonnegative" CHECK (
    "usersTotal" >= 0 AND "entriesTotal" >= 0 AND "watchMinutesTotal" >= 0 AND "ratingsTotal" >= 0
  )
);

CREATE TABLE "SiteStatsHistory" (
  "day" DATE NOT NULL,
  "usersTotal" INTEGER NOT NULL,
  "entriesTotal" INTEGER NOT NULL,
  "movieViewsTotal" INTEGER NOT NULL,
  "episodeViewsTotal" INTEGER NOT NULL,
  "watchMinutesTotal" INTEGER NOT NULL,
  "ratingsTotal" INTEGER NOT NULL,
  "reviewsTotal" INTEGER NOT NULL,
  "postsTotal" INTEGER NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "SiteStatsHistory_pkey" PRIMARY KEY ("day")
);

CREATE TABLE "UserRanking" (
  "userId" UUID NOT NULL,
  "watchMinutes" INTEGER NOT NULL,
  "movieMinutes" INTEGER NOT NULL,
  "tvMinutes" INTEGER NOT NULL,
  "moviesCount" INTEGER NOT NULL,
  "showsCount" INTEGER NOT NULL,
  "episodesCount" INTEGER NOT NULL,
  "entriesCount" INTEGER NOT NULL,
  "ratingsCount" INTEGER NOT NULL,
  "meanScore" DOUBLE PRECISION,
  "reviewsCount" INTEGER NOT NULL,
  "watchTimeRank" INTEGER,
  "moviesRank" INTEGER,
  "showsRank" INTEGER,
  "episodesRank" INTEGER,
  "ratingsRank" INTEGER,
  "reviewsRank" INTEGER,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "UserRanking_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "UserRanking_nonnegative" CHECK (
    "watchMinutes" >= 0 AND "movieMinutes" >= 0 AND "tvMinutes" >= 0 AND
    "moviesCount" >= 0 AND "showsCount" >= 0 AND "episodesCount" >= 0 AND
    "entriesCount" >= 0 AND "ratingsCount" >= 0 AND "reviewsCount" >= 0
  )
);

CREATE INDEX "UserRanking_watchTimeRank_watchMinutes_idx" ON "UserRanking"("watchTimeRank", "watchMinutes" DESC);
CREATE INDEX "UserRanking_moviesRank_moviesCount_idx" ON "UserRanking"("moviesRank", "moviesCount" DESC);
CREATE INDEX "UserRanking_showsRank_showsCount_idx" ON "UserRanking"("showsRank", "showsCount" DESC);
CREATE INDEX "UserRanking_episodesRank_episodesCount_idx" ON "UserRanking"("episodesRank", "episodesCount" DESC);
CREATE INDEX "UserRanking_ratingsRank_ratingsCount_idx" ON "UserRanking"("ratingsRank", "ratingsCount" DESC);
CREATE INDEX "UserRanking_reviewsRank_reviewsCount_idx" ON "UserRanking"("reviewsRank", "reviewsCount" DESC);

ALTER TABLE "UserRanking"
  ADD CONSTRAINT "UserRanking_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Anonymous platform-wide totals and distributions (one row, no user identifiers).
CREATE VIEW "SiteStatsSignal" AS
SELECT
  (SELECT count(*)::int FROM "User") AS "usersTotal",
  (SELECT count(*)::int FROM "User" WHERE "createdAt" > now() - interval '30 days') AS "users30d",
  (
    SELECT count(*)::int
    FROM "User"
    WHERE "visibility" = 'PUBLIC'
      AND coalesce("privacy"->>'library', 'PRIVATE') = 'PUBLIC'
      AND coalesce("privacy"->>'stats', 'PRIVATE') = 'PUBLIC'
  ) AS "publicUsers",
  (SELECT count(*)::int FROM "Media") AS "mediaTotal",
  (SELECT count(*)::int FROM "Media" WHERE "type" = 'MOVIE') AS "moviesCatalog",
  (SELECT count(*)::int FROM "Media" WHERE "type" = 'TV') AS "showsCatalog",
  (SELECT count(*)::int FROM "Episode") AS "episodesCatalog",
  (SELECT count(*)::int FROM "UserMediaEntry" WHERE "status" IS NOT NULL) AS "entriesTotal",
  (
    SELECT count(*)::int
    FROM "UserMediaEntry"
    WHERE "status" IS NOT NULL AND "createdAt" > now() - interval '30 days'
  ) AS "entries30d",
  (
    SELECT count(*)::int
    FROM "UserMediaEntry" e
    JOIN "Media" m ON m."id" = e."mediaId"
    WHERE e."status" IS NOT NULL AND m."type" = 'MOVIE'
  ) AS "movieEntries",
  (
    SELECT count(*)::int
    FROM "UserMediaEntry" e
    JOIN "Media" m ON m."id" = e."mediaId"
    WHERE e."status" IS NOT NULL AND m."type" = 'TV'
  ) AS "tvEntries",
  (
    (SELECT count(*) FROM "UserMediaEntry" WHERE "favorite" = true) +
    (SELECT count(*) FROM "FavoriteEntity")
  )::int AS "favoritesTotal",
  (SELECT count(*)::int FROM "WatchEvent" WHERE "episodeId" IS NULL) AS "movieViewsTotal",
  (SELECT count(*)::int FROM "WatchEvent" WHERE "episodeId" IS NOT NULL) AS "episodeViewsTotal",
  (
    SELECT count(*)::int
    FROM "WatchEvent"
    WHERE NOT "backfill" AND "watchedAt" > now() - interval '30 days' AND "watchedAt" <= now()
  ) AS "views30d",
  (SELECT coalesce(sum(greatest(0, "runtimeMinutes")), 0)::int FROM "WatchEvent") AS "watchMinutesTotal",
  (
    SELECT coalesce(sum(greatest(0, "runtimeMinutes")), 0)::int
    FROM "WatchEvent"
    WHERE "episodeId" IS NULL
  ) AS "movieMinutesTotal",
  (
    SELECT coalesce(sum(greatest(0, "runtimeMinutes")), 0)::int
    FROM "WatchEvent"
    WHERE "episodeId" IS NOT NULL
  ) AS "tvMinutesTotal",
  (
    SELECT coalesce(sum(greatest(0, "runtimeMinutes")), 0)::int
    FROM "WatchEvent"
    WHERE NOT "backfill" AND "watchedAt" > now() - interval '30 days' AND "watchedAt" <= now()
  ) AS "watchMinutes30d",
  (SELECT count(*)::int FROM "UserMediaEntry" WHERE "rating" IS NOT NULL) AS "ratingsTotal",
  (
    SELECT round(avg("rating")::numeric, 1)::double precision
    FROM "UserMediaEntry"
    WHERE "rating" IS NOT NULL
  ) AS "meanScore",
  (SELECT count(*)::int FROM "Review" WHERE "published" = true AND "hiddenAt" IS NULL) AS "reviewsTotal",
  (
    SELECT count(*)::int
    FROM "Review"
    WHERE "published" = true AND "hiddenAt" IS NULL AND "publishedAt" > now() - interval '30 days'
  ) AS "reviews30d",
  (SELECT count(*)::int FROM "CustomList") AS "listsTotal",
  (
    SELECT count(*)::int
    FROM "CommunityPost"
    WHERE "deletedAt" IS NULL AND "removedAt" IS NULL
  ) AS "postsTotal",
  (
    (SELECT count(*) FROM "CommunityComment" WHERE "deletedAt" IS NULL AND "removedAt" IS NULL) +
    (SELECT count(*) FROM "ReviewComment" WHERE "deletedAt" IS NULL AND "hiddenAt" IS NULL)
  )::int AS "commentsTotal",
  (
    SELECT coalesce(
      jsonb_agg(jsonb_build_object('bucket', b.bucket, 'count', coalesce(s.cnt, 0)) ORDER BY b.bucket),
      '[]'::jsonb
    )
    FROM generate_series(10, 100, 10) AS b(bucket)
    LEFT JOIN (
      SELECT least(100, ceil("rating" / 10.0)::int * 10) AS bucket, count(*)::int AS cnt
      FROM "UserMediaEntry"
      WHERE "rating" IS NOT NULL
      GROUP BY 1
    ) s ON s.bucket = b.bucket
  ) AS "scores",
  (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'status', st."status",
          'count', st.cnt,
          'movies', st.movies,
          'shows', st.shows
        )
      ),
      '[]'::jsonb
    )
    FROM (
      SELECT
        e."status",
        count(*)::int AS cnt,
        count(*) FILTER (WHERE m."type" = 'MOVIE')::int AS movies,
        count(*) FILTER (WHERE m."type" = 'TV')::int AS shows
      FROM "UserMediaEntry" e
      JOIN "Media" m ON m."id" = e."mediaId"
      WHERE e."status" IS NOT NULL
      GROUP BY e."status"
    ) st
  ) AS "statuses",
  (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', g."genreId",
          'entries', g.cnt,
          'meanScore', g.mean_score
        )
        ORDER BY g.cnt DESC, g."genreId" ASC
      ),
      '[]'::jsonb
    )
    FROM (
      SELECT
        mg."genreId",
        count(*)::int AS cnt,
        round(avg(e."rating"))::int AS mean_score
      FROM "UserMediaEntry" e
      JOIN "MediaGenre" mg ON mg."mediaId" = e."mediaId"
      WHERE e."status" IS NOT NULL
      GROUP BY mg."genreId"
      ORDER BY count(*) DESC, mg."genreId" ASC
      LIMIT 24
    ) g
  ) AS "genres";

-- Anonymous daily event counts over the last 366 UTC days for time-series analytics.
CREATE VIEW "SiteStatsDailySignal" AS
WITH window_days AS (
  SELECT to_char(d::date, 'YYYY-MM-DD') AS day
  FROM generate_series(
    (now() AT TIME ZONE 'UTC')::date - interval '365 days',
    (now() AT TIME ZONE 'UTC')::date,
    interval '1 day'
  ) AS d
),
daily_users AS (
  SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS cnt
  FROM "User"
  WHERE "createdAt" >= (now() - interval '367 days')
  GROUP BY 1
),
daily_watches AS (
  SELECT
    to_char("watchedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
    count(*) FILTER (WHERE "episodeId" IS NULL)::int AS movie_views,
    count(*) FILTER (WHERE "episodeId" IS NOT NULL)::int AS episode_views,
    coalesce(sum(greatest(0, "runtimeMinutes")), 0)::int AS minutes
  FROM "WatchEvent"
  WHERE NOT "backfill"
    AND "watchedAt" >= (now() - interval '367 days')
    AND "watchedAt" <= now()
  GROUP BY 1
),
daily_entries AS (
  SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS cnt
  FROM "UserMediaEntry"
  WHERE "status" IS NOT NULL AND "createdAt" >= (now() - interval '367 days')
  GROUP BY 1
),
daily_reviews AS (
  SELECT to_char("publishedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS cnt
  FROM "Review"
  WHERE "published" = true AND "hiddenAt" IS NULL AND "publishedAt" >= (now() - interval '367 days')
  GROUP BY 1
),
daily_posts AS (
  SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS cnt
  FROM "CommunityPost"
  WHERE "deletedAt" IS NULL AND "removedAt" IS NULL AND "createdAt" >= (now() - interval '367 days')
  GROUP BY 1
)
SELECT
  w.day,
  coalesce(u.cnt, 0)::int AS "users",
  coalesce(vw.movie_views, 0)::int AS "movieViews",
  coalesce(vw.episode_views, 0)::int AS "episodeViews",
  coalesce(vw.minutes, 0)::int AS "minutes",
  coalesce(en.cnt, 0)::int AS "entries",
  coalesce(rv.cnt, 0)::int AS "reviews",
  coalesce(po.cnt, 0)::int AS "posts"
FROM window_days w
LEFT JOIN daily_users u ON u.day = w.day
LEFT JOIN daily_watches vw ON vw.day = w.day
LEFT JOIN daily_entries en ON en.day = w.day
LEFT JOIN daily_reviews rv ON rv.day = w.day
LEFT JOIN daily_posts po ON po.day = w.day
ORDER BY w.day ASC;

-- Public-only per-user aggregates for the leaderboard.
-- Only profiles with visibility = PUBLIC and public library & stats sections are included,
-- and only entries/watches/reviews marked PUBLIC count.
CREATE VIEW "UserRankingSignal" AS
WITH eligible_users AS (
  SELECT u."id" AS "userId"
  FROM "User" u
  WHERE u."visibility" = 'PUBLIC'
    AND coalesce(u."privacy"->>'library', 'PRIVATE') = 'PUBLIC'
    AND coalesce(u."privacy"->>'stats', 'PRIVATE') = 'PUBLIC'
),
public_entries AS (
  SELECT
    e."userId",
    e."mediaId",
    e."status",
    e."rating",
    m."type"
  FROM "UserMediaEntry" e
  JOIN eligible_users eu ON eu."userId" = e."userId"
  JOIN "Media" m ON m."id" = e."mediaId"
  WHERE e."visibility" = 'PUBLIC'
),
entry_agg AS (
  SELECT
    pe."userId",
    count(*) FILTER (WHERE pe."status" IS NOT NULL)::int AS entries_count,
    count(*) FILTER (
      WHERE pe."type" = 'TV' AND pe."status" IN ('COMPLETED', 'REWATCHING')
    )::int AS shows_count,
    count(*) FILTER (WHERE pe."rating" IS NOT NULL)::int AS ratings_count,
    round(avg(pe."rating")::numeric, 1)::double precision AS mean_score
  FROM public_entries pe
  GROUP BY pe."userId"
),
public_watches AS (
  SELECT
    w."userId",
    w."mediaId",
    w."episodeId",
    greatest(0, w."runtimeMinutes") AS runtime_minutes
  FROM "WatchEvent" w
  JOIN public_entries pe ON pe."userId" = w."userId" AND pe."mediaId" = w."mediaId"
),
watch_agg AS (
  SELECT
    pw."userId",
    coalesce(sum(pw.runtime_minutes), 0)::int AS watch_minutes,
    coalesce(sum(pw.runtime_minutes) FILTER (WHERE pw."episodeId" IS NULL), 0)::int AS movie_minutes,
    coalesce(sum(pw.runtime_minutes) FILTER (WHERE pw."episodeId" IS NOT NULL), 0)::int AS tv_minutes,
    count(DISTINCT pw."episodeId") FILTER (WHERE pw."episodeId" IS NOT NULL)::int AS episodes_count
  FROM public_watches pw
  GROUP BY pw."userId"
),
movie_titles AS (
  SELECT pe."userId", pe."mediaId"
  FROM public_entries pe
  WHERE pe."type" = 'MOVIE' AND pe."status" IN ('COMPLETED', 'REWATCHING')
  UNION
  SELECT pw."userId", pw."mediaId"
  FROM public_watches pw
  WHERE pw."episodeId" IS NULL
),
movie_agg AS (
  SELECT mt."userId", count(DISTINCT mt."mediaId")::int AS movies_count
  FROM movie_titles mt
  GROUP BY mt."userId"
),
review_agg AS (
  SELECT
    r."authorId" AS "userId",
    count(*)::int AS reviews_count
  FROM "Review" r
  JOIN eligible_users eu ON eu."userId" = r."authorId"
  WHERE r."published" = true
    AND r."hiddenAt" IS NULL
    AND r."visibility" = 'PUBLIC'
    AND NOT EXISTS (
      SELECT 1
      FROM "UserMediaEntry" hidden_entry
      WHERE hidden_entry."userId" = r."authorId"
        AND hidden_entry."mediaId" = r."mediaId"
        AND hidden_entry."visibility" <> 'PUBLIC'
    )
  GROUP BY r."authorId"
)
SELECT
  eu."userId",
  coalesce(wa.watch_minutes, 0)::int AS "watchMinutes",
  coalesce(wa.movie_minutes, 0)::int AS "movieMinutes",
  coalesce(wa.tv_minutes, 0)::int AS "tvMinutes",
  coalesce(ma.movies_count, 0)::int AS "moviesCount",
  coalesce(ea.shows_count, 0)::int AS "showsCount",
  coalesce(wa.episodes_count, 0)::int AS "episodesCount",
  coalesce(ea.entries_count, 0)::int AS "entriesCount",
  coalesce(ea.ratings_count, 0)::int AS "ratingsCount",
  ea.mean_score AS "meanScore",
  coalesce(ra.reviews_count, 0)::int AS "reviewsCount"
FROM eligible_users eu
LEFT JOIN entry_agg ea ON ea."userId" = eu."userId"
LEFT JOIN watch_agg wa ON wa."userId" = eu."userId"
LEFT JOIN movie_agg ma ON ma."userId" = eu."userId"
LEFT JOIN review_agg ra ON ra."userId" = eu."userId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "SiteStatsSignal", "SiteStatsDailySignal", "UserRankingSignal" TO taleshelf_worker;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "SiteStatsSnapshot", "SiteStatsHistory", "UserRanking" TO taleshelf_worker;
  END IF;
END
$$;
