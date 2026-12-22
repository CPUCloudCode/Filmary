-- Customisable statistics (layout, overview summaries, type colours) and the anonymous
-- distributions behind "compared with Taleshelf members".

ALTER TABLE "User" ADD COLUMN "statsLayout" JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "User" ADD CONSTRAINT "user_stats_layout_object" CHECK (jsonb_typeof("statsLayout") = 'object');

-- Percentile limits (1 % … 99 %) per figure, refreshed nightly by the worker. No user ids and no
-- single values leave the database: the API only reports where a figure falls.
CREATE TABLE "StatsDistribution" (
  "metric" VARCHAR(16) NOT NULL,
  "population" INTEGER NOT NULL,
  "thresholds" DOUBLE PRECISION[] NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "StatsDistribution_pkey" PRIMARY KEY ("metric")
);

-- Only members with a value count for a figure; mean scores from ten ratings on.
CREATE OR REPLACE VIEW "StatsDistributionSignal" AS
WITH watch AS (
  SELECT
    w."userId",
    count(DISTINCT w."mediaId") FILTER (WHERE w."episodeId" IS NULL)::double precision AS movies,
    count(DISTINCT w."episodeId")::double precision AS episodes,
    sum(greatest(0, w."runtimeMinutes"))::double precision AS minutes
  FROM "WatchEvent" w
  GROUP BY w."userId"
),
rated AS (
  SELECT
    e."userId",
    count(*)::double precision AS rated,
    avg(e."rating")::double precision AS mean
  FROM "UserMediaEntry" e
  WHERE e."rating" IS NOT NULL
  GROUP BY e."userId"
),
books AS (
  SELECT b."userId", count(*)::double precision AS books
  FROM "BookEntry" b
  WHERE b."status" = 'COMPLETED'
  GROUP BY b."userId"
),
metrics AS (
  SELECT 'movies'::text AS metric, movies AS value FROM watch WHERE movies > 0
  UNION ALL SELECT 'episodes', episodes FROM watch WHERE episodes > 0
  UNION ALL SELECT 'minutes', minutes FROM watch WHERE minutes > 0
  UNION ALL SELECT 'rated', rated FROM rated
  UNION ALL SELECT 'meanScore', mean FROM rated WHERE rated >= 10
  UNION ALL SELECT 'books', books FROM books
)
SELECT
  m.metric,
  count(*)::int AS population,
  percentile_cont(ARRAY[0.01,0.02,0.03,0.04,0.05,0.06,0.07,0.08,0.09,0.10,0.11,0.12,0.13,0.14,0.15,0.16,0.17,0.18,0.19,0.20,0.21,0.22,0.23,0.24,0.25,0.26,0.27,0.28,0.29,0.30,0.31,0.32,0.33,0.34,0.35,0.36,0.37,0.38,0.39,0.40,0.41,0.42,0.43,0.44,0.45,0.46,0.47,0.48,0.49,0.50,0.51,0.52,0.53,0.54,0.55,0.56,0.57,0.58,0.59,0.60,0.61,0.62,0.63,0.64,0.65,0.66,0.67,0.68,0.69,0.70,0.71,0.72,0.73,0.74,0.75,0.76,0.77,0.78,0.79,0.80,0.81,0.82,0.83,0.84,0.85,0.86,0.87,0.88,0.89,0.90,0.91,0.92,0.93,0.94,0.95,0.96,0.97,0.98,0.99]::double precision[]) WITHIN GROUP (ORDER BY m.value) AS thresholds
FROM metrics m
GROUP BY m.metric;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "StatsDistributionSignal" TO taleshelf_worker;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "StatsDistribution" TO taleshelf_worker;
  END IF;
END
$$;
