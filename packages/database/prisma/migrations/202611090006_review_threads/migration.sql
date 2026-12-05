-- Existing review audiences are preserved; only new defaults change.
ALTER TABLE "Review" ALTER COLUMN "visibility" SET DEFAULT 'PUBLIC';
ALTER TABLE "ReviewComment" ADD COLUMN "parentId" UUID;
ALTER TABLE "ReviewComment" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
ALTER TABLE "ReviewComment" DROP CONSTRAINT "ReviewComment_content_check";
ALTER TABLE "ReviewComment" ADD CONSTRAINT "ReviewComment_content_check" CHECK ("deletedAt" IS NOT NULL OR length(trim("body")) > 0);
CREATE UNIQUE INDEX "ReviewComment_id_reviewId_key" ON "ReviewComment"("id", "reviewId");
CREATE INDEX "ReviewComment_reviewId_parentId_createdAt_id_idx" ON "ReviewComment"("reviewId", "parentId", "createdAt", "id");
ALTER TABLE "ReviewComment" ADD CONSTRAINT "ReviewComment_parentId_reviewId_fkey"
  FOREIGN KEY ("parentId", "reviewId") REFERENCES "ReviewComment"("id", "reviewId") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "ReviewComment" ADD CONSTRAINT "ReviewComment_not_self_parent" CHECK ("parentId" IS NULL OR "parentId" <> "id");
-- A score can exist without inventing a tracking status or favourite.
ALTER TABLE "UserMediaEntry" DROP CONSTRAINT "entry_status_or_favorite";
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "entry_status_or_favorite_or_rating"
  CHECK ("status" IS NOT NULL OR "favorite" OR "rating" IS NOT NULL);
