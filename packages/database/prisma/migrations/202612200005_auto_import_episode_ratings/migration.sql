ALTER TABLE "TmdbConnection" ADD COLUMN "importEpisodeRatings" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TraktConnection" ADD COLUMN "importEpisodeRatings" BOOLEAN NOT NULL DEFAULT false;
