-- What a community is about: films and series, books or both.
ALTER TABLE "Community" ADD COLUMN "focus" VARCHAR(8) NOT NULL DEFAULT 'SCREEN';
ALTER TABLE "Community" ADD CONSTRAINT "Community_focus_check" CHECK ("focus" IN ('SCREEN','BOOKS','BOTH'));
CREATE INDEX "Community_focus_idx" ON "Community"("focus");

-- Communities and posts can point at books of the Taleshelf catalog.
ALTER TABLE "CommunityReference" ADD COLUMN "bookId" UUID;
ALTER TABLE "CommunityReference" DROP CONSTRAINT "CommunityReference_target";
ALTER TABLE "CommunityReference" ADD CONSTRAINT "CommunityReference_target" CHECK (
  ("mediaId" IS NOT NULL AND "personTmdbId" IS NULL AND "bookId" IS NULL)
  OR ("mediaId" IS NULL AND "personTmdbId" IS NOT NULL AND "personName" IS NOT NULL AND "bookId" IS NULL)
  OR ("mediaId" IS NULL AND "personTmdbId" IS NULL AND "bookId" IS NOT NULL)
);
CREATE INDEX "CommunityReference_bookId_idx" ON "CommunityReference"("bookId");
ALTER TABLE "CommunityReference" ADD CONSTRAINT "CommunityReference_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "BookWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Wide header picture of a community (cropped to 4:1 in the browser).
CREATE TABLE "CommunityBanner" (
  "communityId" UUID NOT NULL,
  "mime" VARCHAR(20) NOT NULL,
  "data" BYTEA NOT NULL,
  "version" VARCHAR(16) NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CommunityBanner_pkey" PRIMARY KEY ("communityId")
);
ALTER TABLE "CommunityBanner" ADD CONSTRAINT "CommunityBanner_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Official communities: app topics concern everything, plus a place for readers.
UPDATE "Community" SET "focus" = 'BOTH' WHERE "official" AND "slug" IN ('feedback', 'news');
INSERT INTO "Community" ("id", "slug", "name", "description", "accent", "icon", "official", "focus", "updatedAt")
VALUES (gen_random_uuid(), 'books', 'Books', 'Everything about books and reading.', 'orange', 'book', true, 'BOOKS', CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;
