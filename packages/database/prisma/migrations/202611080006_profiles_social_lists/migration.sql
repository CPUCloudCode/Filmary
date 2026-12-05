-- Additive: profile images and personalisation, rating scales, following/blocking,
-- list activity for the feed and richer custom lists. No existing data is removed.
CREATE TYPE "ScoreFormat" AS ENUM ('POINT_100', 'POINT_10_DECIMAL', 'POINT_10', 'POINT_5_DECIMAL', 'POINT_5');
CREATE TYPE "ImageKind" AS ENUM ('AVATAR', 'BANNER');

ALTER TABLE "User" ALTER COLUMN "bio" TYPE VARCHAR(2000);
ALTER TABLE "User" ADD COLUMN "accent" VARCHAR(16) NOT NULL DEFAULT 'violet';
ALTER TABLE "User" ADD COLUMN "scoreFormat" "ScoreFormat" NOT NULL DEFAULT 'POINT_100';
ALTER TABLE "User" ADD CONSTRAINT "user_accent_values" CHECK (
  "accent" IN ('violet', 'blue', 'cyan', 'green', 'amber', 'orange', 'red', 'pink')
);

-- Images are small, client-cropped WebP/JPEG/PNG files; versions bust browser caches.
CREATE TABLE "UserImage" (
    "userId" UUID NOT NULL,
    "kind" "ImageKind" NOT NULL,
    "mime" VARCHAR(20) NOT NULL,
    "data" BYTEA NOT NULL,
    "version" VARCHAR(16) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "UserImage_pkey" PRIMARY KEY ("userId","kind"),
    CONSTRAINT "user_image_mime" CHECK ("mime" IN ('image/webp', 'image/jpeg', 'image/png')),
    CONSTRAINT "user_image_size" CHECK (octet_length("data") BETWEEN 1 AND 3145728)
);
ALTER TABLE "UserImage" ADD CONSTRAINT "UserImage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Follow" (
    "followerId" UUID NOT NULL,
    "followingId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Follow_pkey" PRIMARY KEY ("followerId","followingId"),
    CONSTRAINT "follow_not_self" CHECK ("followerId" <> "followingId")
);
CREATE INDEX "Follow_followingId_idx" ON "Follow"("followingId");
ALTER TABLE "Follow" ADD CONSTRAINT "Follow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Follow" ADD CONSTRAINT "Follow_followingId_fkey" FOREIGN KEY ("followingId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Block" (
    "blockerId" UUID NOT NULL,
    "blockedId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Block_pkey" PRIMARY KEY ("blockerId","blockedId"),
    CONSTRAINT "block_not_self" CHECK ("blockerId" <> "blockedId")
);
CREATE INDEX "Block_blockedId_idx" ON "Block"("blockedId");
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- List status changes ("plans to watch", "completed", "dropped") for the activity feed.
CREATE TABLE "ListActivity" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "status" "TrackingStatus" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ListActivity_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ListActivity_userId_createdAt_idx" ON "ListActivity"("userId", "createdAt" DESC);
CREATE INDEX "ListActivity_createdAt_idx" ON "ListActivity"("createdAt" DESC);
ALTER TABLE "ListActivity" ADD CONSTRAINT "ListActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ListActivity" ADD CONSTRAINT "ListActivity_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Custom lists: ordering and timestamps.
ALTER TABLE "CustomList" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CustomList" ADD COLUMN "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "CustomList" ADD COLUMN "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "CustomList" ALTER COLUMN "description" TYPE VARCHAR(500);
ALTER TABLE "CustomListItem" ADD COLUMN "addedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Entry/list visibility now means: PRIVATE = hidden from others, anything else follows the
-- profile's own visibility (which stays PRIVATE by default). The editor previously always sent
-- PRIVATE without offering a choice, so existing rows carry no deliberate decision.
UPDATE "UserMediaEntry" SET "visibility" = 'PUBLIC' WHERE "visibility" = 'PRIVATE';
ALTER TABLE "UserMediaEntry" ALTER COLUMN "visibility" SET DEFAULT 'PUBLIC';
UPDATE "CustomList" SET "visibility" = 'PUBLIC' WHERE "visibility" = 'PRIVATE';
ALTER TABLE "CustomList" ALTER COLUMN "visibility" SET DEFAULT 'PUBLIC';
