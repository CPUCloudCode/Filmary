-- Watch calendar: exact air times (optional TVmaze source), precomputed season charts and movie
-- releases per country. The worker fills everything; requests only read these tables.
ALTER TABLE "Episode" ADD COLUMN "airsAt" TIMESTAMPTZ(3);
CREATE INDEX "Episode_airsAt_idx" ON "Episode"("airsAt");
ALTER TABLE "Media"
  ADD COLUMN "tvmazeId" INTEGER,
  ADD COLUMN "tvmazeCheckedAt" TIMESTAMPTZ(3),
  ADD COLUMN "calendarCheckedAt" TIMESTAMPTZ(3);

CREATE TABLE "CalendarSeasonEntry" (
  "season" VARCHAR(11) NOT NULL CHECK ("season" ~ '^[0-9]{4}-(WINTER|SPRING|SUMMER|FALL)$'),
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "kind" VARCHAR(10) NOT NULL CHECK ("kind" IN ('NEW', 'RETURNING', 'CONTINUING')),
  "rank" INTEGER NOT NULL,
  "startDate" DATE,
  "seasonNumber" INTEGER,
  "nextEpisodeSeason" INTEGER,
  "nextEpisodeNumber" INTEGER,
  "nextEpisodeDate" DATE,
  "network" VARCHAR(120),
  "networkLogo" VARCHAR(200),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("season", "mediaId")
);
CREATE INDEX "CalendarSeasonEntry_season_rank_idx" ON "CalendarSeasonEntry"("season", "rank");

CREATE TABLE "CalendarRelease" (
  "region" VARCHAR(2) NOT NULL CHECK ("region" ~ '^[A-Z]{2}$'),
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "kind" VARCHAR(8) NOT NULL CHECK ("kind" IN ('CINEMA', 'DIGITAL')),
  "date" DATE NOT NULL,
  "rank" INTEGER NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("region", "mediaId", "kind")
);
CREATE INDEX "CalendarRelease_region_date_idx" ON "CalendarRelease"("region", "date");

-- Aggregates without people for the worker: titles in libraries (tracking = series someone
-- watches, plans or paused) and the confirmed streaming countries in use.
CREATE VIEW "LibraryMediaSignal" AS
  SELECT e."mediaId", m."type",
         count(*)::int AS "entries",
         count(*) FILTER (WHERE e."status" IN ('WATCHING', 'REWATCHING', 'PLANNING', 'ON_HOLD'))::int AS "tracking"
  FROM "UserMediaEntry" e
  JOIN "Media" m ON m."id" = e."mediaId"
  WHERE e."status" IS NOT NULL
  GROUP BY e."mediaId", m."type";
CREATE VIEW "StreamingRegionSignal" AS
  SELECT DISTINCT "streamingRegion" AS "region" FROM "User" WHERE "streamingRegion" IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "LibraryMediaSignal", "StreamingRegionSignal" TO taleshelf_worker;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "CalendarSeasonEntry", "CalendarRelease" TO taleshelf_worker;
  END IF;
END
$$;
