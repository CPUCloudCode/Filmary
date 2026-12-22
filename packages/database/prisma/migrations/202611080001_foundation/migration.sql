-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "MediaType" AS ENUM ('MOVIE', 'TV');

-- CreateEnum
CREATE TYPE "TrackingStatus" AS ENUM ('PLANNING', 'WATCHING', 'COMPLETED', 'ON_HOLD', 'DROPPED', 'REWATCHING');

-- CreateEnum
CREATE TYPE "Visibility" AS ENUM ('PRIVATE', 'FOLLOWERS', 'PUBLIC');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "username" VARCHAR(24) NOT NULL,
    "displayName" VARCHAR(60) NOT NULL,
    "bio" VARCHAR(500) NOT NULL DEFAULT '',
    "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Berlin',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Media" (
    "id" UUID NOT NULL,
    "type" "MediaType" NOT NULL,
    "title" TEXT NOT NULL,
    "originalTitle" TEXT NOT NULL,
    "overview" TEXT NOT NULL DEFAULT '',
    "posterPath" TEXT,
    "backdropPath" TEXT,
    "releaseDate" DATE,
    "runtimeMinutes" INTEGER,
    "communityRating" DOUBLE PRECISION,
    "language" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "metadataUpdatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalReference" (
    "id" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "type" "MediaType" NOT NULL,
    "externalId" TEXT NOT NULL,

    CONSTRAINT "ExternalReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Genre" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Genre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaGenre" (
    "mediaId" UUID NOT NULL,
    "genreId" TEXT NOT NULL,

    CONSTRAINT "MediaGenre_pkey" PRIMARY KEY ("mediaId","genreId")
);

-- CreateTable
CREATE TABLE "Season" (
    "id" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Season_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Episode" (
    "id" UUID NOT NULL,
    "seasonId" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "airDate" DATE,
    "runtimeMinutes" INTEGER,

    CONSTRAINT "Episode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserMediaEntry" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "status" "TrackingStatus" NOT NULL DEFAULT 'PLANNING',
    "rating" INTEGER,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UserMediaEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EpisodeProgress" (
    "userId" UUID NOT NULL,
    "episodeId" UUID NOT NULL,
    "completedAt" TIMESTAMPTZ(3) NOT NULL,
    "rating" INTEGER,

    CONSTRAINT "EpisodeProgress_pkey" PRIMARY KEY ("userId","episodeId")
);

-- CreateTable
CREATE TABLE "WatchEvent" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "episodeId" UUID,
    "watchedAt" TIMESTAMPTZ(3) NOT NULL,
    "runtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "WatchEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomList" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',

    CONSTRAINT "CustomList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomListItem" (
    "listId" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "CustomListItem_pkey" PRIMARY KEY ("listId","mediaId")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_issuer_subject_key" ON "User"("issuer", "subject");

-- CreateIndex
CREATE INDEX "Media_type_releaseDate_idx" ON "Media"("type", "releaseDate");

-- CreateIndex
CREATE INDEX "Media_metadataUpdatedAt_idx" ON "Media"("metadataUpdatedAt");

-- CreateIndex
CREATE INDEX "Media_title_idx" ON "Media"("title");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalReference_provider_type_externalId_key" ON "ExternalReference"("provider", "type", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalReference_mediaId_provider_key" ON "ExternalReference"("mediaId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "Season_mediaId_number_key" ON "Season"("mediaId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Season_id_mediaId_key" ON "Season"("id", "mediaId");

-- CreateIndex
CREATE INDEX "Episode_airDate_idx" ON "Episode"("airDate");

-- CreateIndex
CREATE UNIQUE INDEX "Episode_seasonId_number_key" ON "Episode"("seasonId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Episode_id_mediaId_key" ON "Episode"("id", "mediaId");

-- CreateIndex
CREATE INDEX "UserMediaEntry_userId_status_updatedAt_idx" ON "UserMediaEntry"("userId", "status", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "UserMediaEntry_userId_updatedAt_idx" ON "UserMediaEntry"("userId", "updatedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "UserMediaEntry_userId_mediaId_key" ON "UserMediaEntry"("userId", "mediaId");

-- CreateIndex
CREATE INDEX "WatchEvent_userId_watchedAt_idx" ON "WatchEvent"("userId", "watchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WatchEvent_userId_idempotencyKey_key" ON "WatchEvent"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "CustomList_userId_idx" ON "CustomList"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomListItem_listId_position_key" ON "CustomListItem"("listId", "position");

-- CreateIndex
CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "ExternalReference" ADD CONSTRAINT "ExternalReference_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaGenre" ADD CONSTRAINT "MediaGenre_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaGenre" ADD CONSTRAINT "MediaGenre_genreId_fkey" FOREIGN KEY ("genreId") REFERENCES "Genre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Episode" ADD CONSTRAINT "Episode_seasonId_mediaId_fkey" FOREIGN KEY ("seasonId", "mediaId") REFERENCES "Season"("id", "mediaId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Episode" ADD CONSTRAINT "Episode_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "UserMediaEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "UserMediaEntry_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EpisodeProgress" ADD CONSTRAINT "EpisodeProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EpisodeProgress" ADD CONSTRAINT "EpisodeProgress_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchEvent" ADD CONSTRAINT "WatchEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchEvent" ADD CONSTRAINT "WatchEvent_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchEvent" ADD CONSTRAINT "WatchEvent_episodeId_mediaId_fkey" FOREIGN KEY ("episodeId", "mediaId") REFERENCES "Episode"("id", "mediaId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomList" ADD CONSTRAINT "CustomList_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomListItem" ADD CONSTRAINT "CustomListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "CustomList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomListItem" ADD CONSTRAINT "CustomListItem_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Domain constraints are enforced for direct SQL clients as well as API requests.
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "entry_rating_range" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 100);
ALTER TABLE "EpisodeProgress" ADD CONSTRAINT "episode_rating_range" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 100);
ALTER TABLE "Media" ADD CONSTRAINT "media_runtime_nonnegative" CHECK ("runtimeMinutes" IS NULL OR "runtimeMinutes" >= 0);
ALTER TABLE "Media" ADD CONSTRAINT "media_community_rating_range" CHECK ("communityRating" IS NULL OR "communityRating" BETWEEN 0 AND 100);
ALTER TABLE "Season" ADD CONSTRAINT "season_number_nonnegative" CHECK ("number" >= 0);
ALTER TABLE "Episode" ADD CONSTRAINT "episode_number_nonnegative" CHECK ("number" >= 0);
ALTER TABLE "Episode" ADD CONSTRAINT "episode_runtime_nonnegative" CHECK ("runtimeMinutes" IS NULL OR "runtimeMinutes" >= 0);
ALTER TABLE "WatchEvent" ADD CONSTRAINT "watch_runtime_nonnegative" CHECK ("runtimeMinutes" >= 0);
ALTER TABLE "CustomListItem" ADD CONSTRAINT "list_position_nonnegative" CHECK ("position" >= 0);
ALTER TABLE "User" ADD CONSTRAINT "username_format" CHECK ("username" ~ '^[a-z][a-z0-9_]{2,23}$');

-- Worker credentials cannot read personal profiles, notes, sessions or history.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "Media", "ExternalReference", "Genre", "MediaGenre", "Season", "Episode" TO taleshelf_worker;
  END IF;
END
$$;

CREATE FUNCTION enforce_media_kind() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind "MediaType";
BEGIN
  IF TG_TABLE_NAME = 'Media' THEN
    IF NEW.type <> OLD.type THEN RAISE EXCEPTION 'Media type is immutable'; END IF;
    RETURN NEW;
  END IF;
  SELECT type INTO kind FROM "Media" WHERE id = NEW."mediaId";
  IF TG_TABLE_NAME = 'Season' AND kind <> 'TV' THEN
    RAISE EXCEPTION 'Only TV titles may have seasons';
  ELSIF TG_TABLE_NAME = 'ExternalReference' AND kind <> NEW.type THEN
    RAISE EXCEPTION 'External reference type must match media';
  ELSIF TG_TABLE_NAME = 'WatchEvent' AND NEW."episodeId" IS NULL AND kind <> 'MOVIE' THEN
    RAISE EXCEPTION 'TV watches require an episode';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER media_kind_immutable BEFORE UPDATE OF type ON "Media" FOR EACH ROW EXECUTE FUNCTION enforce_media_kind();
CREATE TRIGGER season_kind_check BEFORE INSERT OR UPDATE ON "Season" FOR EACH ROW EXECUTE FUNCTION enforce_media_kind();
CREATE TRIGGER reference_kind_check BEFORE INSERT OR UPDATE ON "ExternalReference" FOR EACH ROW EXECUTE FUNCTION enforce_media_kind();
CREATE TRIGGER watch_kind_check BEFORE INSERT OR UPDATE ON "WatchEvent" FOR EACH ROW EXECUTE FUNCTION enforce_media_kind();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_app') THEN
    REVOKE UPDATE, DELETE ON "AuditEvent" FROM taleshelf_app;
  END IF;
END $$;
