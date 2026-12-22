-- Additive: localized metadata, box-office/people snapshots and favourite people/companies.
CREATE TYPE "FavoriteKind" AS ENUM ('PERSON', 'COMPANY', 'NETWORK');

ALTER TABLE "Media" ADD COLUMN "budget" DOUBLE PRECISION;
ALTER TABLE "Media" ADD COLUMN "revenue" DOUBLE PRECISION;
ALTER TABLE "Media" ADD COLUMN "people" JSONB;
ALTER TABLE "Media" ADD CONSTRAINT "media_money_nonnegative" CHECK (
  ("budget" IS NULL OR "budget" >= 0) AND ("revenue" IS NULL OR "revenue" >= 0)
);

CREATE TABLE "MediaTranslation" (
    "mediaId" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "overview" TEXT NOT NULL DEFAULT '',
    "tagline" TEXT NOT NULL DEFAULT '',
    "posterPath" TEXT,
    "backdropPath" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MediaTranslation_pkey" PRIMARY KEY ("mediaId","language")
);
CREATE TABLE "EpisodeTranslation" (
    "episodeId" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "overview" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "EpisodeTranslation_pkey" PRIMARY KEY ("episodeId","language")
);
CREATE TABLE "FavoriteEntity" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "FavoriteKind" NOT NULL,
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "imagePath" TEXT,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FavoriteEntity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FavoriteEntity_userId_kind_externalId_key" ON "FavoriteEntity"("userId", "kind", "externalId");
CREATE INDEX "FavoriteEntity_userId_createdAt_idx" ON "FavoriteEntity"("userId", "createdAt" DESC);
ALTER TABLE "MediaTranslation" ADD CONSTRAINT "MediaTranslation_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EpisodeTranslation" ADD CONSTRAINT "EpisodeTranslation_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FavoriteEntity" ADD CONSTRAINT "FavoriteEntity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FavoriteEntity" ADD CONSTRAINT "favorite_external_id_format" CHECK ("externalId" ~ '^[1-9][0-9]{0,11}$');
ALTER TABLE "MediaTranslation" ADD CONSTRAINT "translation_language_format" CHECK ("language" ~ '^[a-z]{2}-[A-Z]{2}$');
ALTER TABLE "EpisodeTranslation" ADD CONSTRAINT "episode_translation_language_format" CHECK ("language" ~ '^[a-z]{2}-[A-Z]{2}$');

-- The worker maintains metadata (including translations) but never personal favourites.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "MediaTranslation", "EpisodeTranslation" TO taleshelf_worker;
  END IF;
END
$$;
