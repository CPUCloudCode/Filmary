-- Taleshelf figures per title for the title rankings and the Taleshelf/combined discovery sort.
-- Like the member rankings, only public libraries count: profiles with visibility = PUBLIC and
-- public library & stats sections, and only their PUBLIC entries and viewings of those titles.
CREATE TABLE "MediaStats" (
  "mediaId" UUID NOT NULL,
  "type" "MediaType" NOT NULL,
  "members" INTEGER NOT NULL,
  "watchers" INTEGER NOT NULL,
  "views" INTEGER NOT NULL,
  "ratings" INTEGER NOT NULL,
  "meanScore" DOUBLE PRECISION,
  "weightedScore" DOUBLE PRECISION,
  "favorites" INTEGER NOT NULL,
  "watchedRank" INTEGER,
  "scoreRank" INTEGER,
  "favoritesRank" INTEGER,
  "membersRank" INTEGER,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MediaStats_pkey" PRIMARY KEY ("mediaId"),
  CONSTRAINT "MediaStats_values" CHECK (
    "members" >= 0 AND "watchers" >= 0 AND "views" >= 0 AND "ratings" >= 0 AND "favorites" >= 0
  )
);
CREATE INDEX "MediaStats_type_watchedRank_idx" ON "MediaStats"("type", "watchedRank");
CREATE INDEX "MediaStats_type_scoreRank_idx" ON "MediaStats"("type", "scoreRank");
CREATE INDEX "MediaStats_type_favoritesRank_idx" ON "MediaStats"("type", "favoritesRank");
CREATE INDEX "MediaStats_type_membersRank_idx" ON "MediaStats"("type", "membersRank");
ALTER TABLE "MediaStats"
  ADD CONSTRAINT "MediaStats_mediaId_fkey"
  FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One row per title with public activity, no user identifiers. Ranks are competition ranks
-- (1, 2, 2, 4) per media type; titles without a value in a discipline stay unranked (NULL).
-- weightedScore: Bayesian average towards the mean of all public ratings (prior weight 5).
CREATE VIEW "MediaStatsSignal" AS
WITH eligible_users AS (
  SELECT u."id" AS "userId"
  FROM "User" u
  WHERE u."visibility" = 'PUBLIC'
    AND coalesce(u."privacy"->>'library', 'PRIVATE') = 'PUBLIC'
    AND coalesce(u."privacy"->>'stats', 'PRIVATE') = 'PUBLIC'
),
public_entries AS (
  SELECT e."userId", e."mediaId", e."status", e."rating", e."favorite"
  FROM "UserMediaEntry" e
  JOIN eligible_users eu ON eu."userId" = e."userId"
  WHERE e."visibility" = 'PUBLIC'
),
public_views AS (
  SELECT w."userId", w."mediaId", count(*)::int AS views
  FROM "WatchEvent" w
  JOIN public_entries pe ON pe."userId" = w."userId" AND pe."mediaId" = w."mediaId"
  GROUP BY w."userId", w."mediaId"
),
per_title AS (
  SELECT
    pe."mediaId",
    count(*) FILTER (WHERE pe."status" IS NOT NULL) AS members,
    count(*) FILTER (
      WHERE pe."status" IN ('COMPLETED', 'REWATCHING') OR coalesce(pv.views, 0) > 0
    ) AS watchers,
    coalesce(sum(pv.views), 0) AS views,
    count(pe."rating") AS ratings,
    avg(pe."rating") AS mean_score,
    count(*) FILTER (WHERE pe."favorite") AS favorites
  FROM public_entries pe
  LEFT JOIN public_views pv ON pv."userId" = pe."userId" AND pv."mediaId" = pe."mediaId"
  GROUP BY pe."mediaId"
),
prior AS (
  SELECT coalesce(avg("rating"), 70) AS mean FROM public_entries WHERE "rating" IS NOT NULL
),
scored AS (
  SELECT
    p.*,
    m."type",
    CASE WHEN p.ratings > 0 THEN (p.ratings * p.mean_score + 5 * prior.mean) / (p.ratings + 5) END
      AS weighted
  FROM per_title p
  JOIN "Media" m ON m."id" = p."mediaId"
  CROSS JOIN prior
)
SELECT
  "mediaId",
  "type",
  members::int AS "members",
  watchers::int AS "watchers",
  views::int AS "views",
  ratings::int AS "ratings",
  round(mean_score::numeric, 1)::double precision AS "meanScore",
  round(weighted::numeric, 1)::double precision AS "weightedScore",
  favorites::int AS "favorites",
  CASE WHEN watchers > 0 THEN
    rank() OVER (PARTITION BY "type" ORDER BY watchers DESC, views DESC, members DESC)
  END::int AS "watchedRank",
  CASE WHEN ratings > 0 THEN
    rank() OVER (PARTITION BY "type" ORDER BY weighted DESC NULLS LAST, ratings DESC)
  END::int AS "scoreRank",
  CASE WHEN favorites > 0 THEN
    rank() OVER (PARTITION BY "type" ORDER BY favorites DESC, watchers DESC)
  END::int AS "favoritesRank",
  CASE WHEN members > 0 THEN
    rank() OVER (PARTITION BY "type" ORDER BY members DESC, watchers DESC)
  END::int AS "membersRank"
FROM scored;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "MediaStatsSignal" TO taleshelf_worker;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "MediaStats" TO taleshelf_worker;
  END IF;
END
$$;
