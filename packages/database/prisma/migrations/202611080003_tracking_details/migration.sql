-- Additive: richer title metadata, season/episode details and personal tracking dates.
ALTER TABLE "Media" ADD COLUMN "voteCount" INTEGER;
ALTER TABLE "Media" ADD COLUMN "popularity" DOUBLE PRECISION;
ALTER TABLE "Media" ADD COLUMN "tagline" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Media" ADD COLUMN "productionStatus" TEXT;
ALTER TABLE "Media" ADD COLUMN "originalLanguage" TEXT;
ALTER TABLE "Media" ADD COLUMN "seasonCount" INTEGER;
ALTER TABLE "Media" ADD COLUMN "episodeCount" INTEGER;

ALTER TABLE "Season" ADD COLUMN "overview" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Season" ADD COLUMN "posterPath" TEXT;
ALTER TABLE "Season" ADD COLUMN "airDate" DATE;
ALTER TABLE "Season" ADD COLUMN "episodeCount" INTEGER;
ALTER TABLE "Season" ADD COLUMN "episodesImportedAt" TIMESTAMPTZ(3);

ALTER TABLE "Episode" ADD COLUMN "overview" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Episode" ADD COLUMN "stillPath" TEXT;

ALTER TABLE "UserMediaEntry" ADD COLUMN "startedAt" DATE;
ALTER TABLE "UserMediaEntry" ADD COLUMN "completedAt" DATE;

CREATE INDEX "WatchEvent_userId_mediaId_idx" ON "WatchEvent"("userId", "mediaId");

ALTER TABLE "Media" ADD CONSTRAINT "media_counts_nonnegative" CHECK (
  ("voteCount" IS NULL OR "voteCount" >= 0) AND
  ("seasonCount" IS NULL OR "seasonCount" >= 0) AND
  ("episodeCount" IS NULL OR "episodeCount" >= 0)
);
ALTER TABLE "Season" ADD CONSTRAINT "season_episode_count_nonnegative" CHECK ("episodeCount" IS NULL OR "episodeCount" >= 0);
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "entry_dates_ordered" CHECK (
  "startedAt" IS NULL OR "completedAt" IS NULL OR "completedAt" >= "startedAt"
);
