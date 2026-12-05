-- Public rankings count every film and episode once per member: rewatches (tracked or
-- entered as a count) would otherwise let anyone climb the watch-time board.
-- Same columns as before, so the view keeps its grants.
CREATE OR REPLACE VIEW "UserRankingSignal" AS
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
-- Rewatches do not count: one row per member and film/episode, the first viewing's runtime.
public_watches AS (
  SELECT DISTINCT ON (w."userId", coalesce(w."episodeId", w."mediaId"))
    w."userId",
    w."mediaId",
    w."episodeId",
    greatest(0, w."runtimeMinutes") AS runtime_minutes
  FROM "WatchEvent" w
  JOIN public_entries pe ON pe."userId" = w."userId" AND pe."mediaId" = w."mediaId"
  ORDER BY w."userId", coalesce(w."episodeId", w."mediaId"), w."watchedAt", w."id"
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
