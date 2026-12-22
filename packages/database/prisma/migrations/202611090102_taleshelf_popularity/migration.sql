-- Taleshelf's own popularity per title. The worker never reads personal tables: it only sees the
-- aggregate view below (one row per title, no user ids) and writes the computed result.
CREATE TABLE "MediaPopularity" (
  "mediaId" UUID NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "members" INTEGER NOT NULL,
  "views" INTEGER NOT NULL,
  "rank" INTEGER,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MediaPopularity_pkey" PRIMARY KEY ("mediaId"),
  CONSTRAINT "MediaPopularity_values" CHECK ("score" >= 0 AND "members" >= 0 AND "views" >= 0)
);
CREATE INDEX "MediaPopularity_score_idx" ON "MediaPopularity"("score" DESC);
ALTER TABLE "MediaPopularity" ADD CONSTRAINT "MediaPopularity_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Activity of the last 30 days, each person counted once per title, kind and day, weighted and
-- decayed with a half-life of seven days. Catch-up logging (backfill) is not activity.
CREATE VIEW "MediaPopularitySignal" AS
WITH activity AS (
  SELECT "mediaId", "userId", date_trunc('day', "createdAt") AS day, 5 AS weight
  FROM "ListActivity"
  WHERE "createdAt" > now() - interval '30 days'
  UNION ALL
  SELECT "mediaId", "userId", date_trunc('day', "watchedAt"), 2
  FROM "WatchEvent"
  WHERE "watchedAt" > now() - interval '30 days' AND NOT "backfill" AND "watchedAt" <= now()
  UNION ALL
  SELECT "mediaId", "authorId", date_trunc('day', "publishedAt"), 8
  FROM "Review"
  WHERE "published" AND "hiddenAt" IS NULL AND "publishedAt" > now() - interval '30 days'
  UNION ALL
  SELECT r."mediaId", p."authorId", date_trunc('day', p."createdAt"), 4
  FROM "CommunityReference" r
  JOIN "CommunityPost" p ON p."id" = r."postId"
  WHERE r."mediaId" IS NOT NULL
    AND p."authorId" IS NOT NULL
    AND p."deletedAt" IS NULL
    AND p."removedAt" IS NULL
    AND p."createdAt" > now() - interval '30 days'
),
distinct_activity AS (
  SELECT "mediaId", "userId", day, max(weight) AS weight
  FROM activity
  GROUP BY "mediaId", "userId", day, weight
)
SELECT
  "mediaId",
  sum(weight * exp(-ln(2) * extract(epoch FROM (now() - day)) / (7 * 86400)))::double precision AS "activity",
  count(DISTINCT "userId")::integer AS "members"
FROM distinct_activity
GROUP BY "mediaId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "MediaPopularitySignal" TO taleshelf_worker;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "MediaPopularity" TO taleshelf_worker;
  END IF;
END
$$;
