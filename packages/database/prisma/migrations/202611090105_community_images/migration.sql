-- Community pictures: a curated icon by default, optionally an uploaded square image.
ALTER TABLE "Community" ADD COLUMN "icon" VARCHAR(16) NOT NULL DEFAULT 'clapperboard';

CREATE TABLE "CommunityImage" (
  "communityId" UUID NOT NULL,
  "mime" VARCHAR(20) NOT NULL,
  "data" BYTEA NOT NULL,
  "version" VARCHAR(16) NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CommunityImage_pkey" PRIMARY KEY ("communityId")
);
ALTER TABLE "CommunityImage" ADD CONSTRAINT "CommunityImage_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Fitting icons for the official communities.
UPDATE "Community" SET "icon" = 'messages' WHERE "official" AND "slug" = 'general';
UPDATE "Community" SET "icon" = 'popcorn' WHERE "official" AND "slug" = 'recommendations';
UPDATE "Community" SET "icon" = 'megaphone' WHERE "official" AND "slug" = 'news';
UPDATE "Community" SET "icon" = 'brain' WHERE "official" AND "slug" = 'theories';
UPDATE "Community" SET "icon" = 'lightbulb' WHERE "official" AND "slug" = 'feedback';
