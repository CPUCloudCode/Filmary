-- Additive: community ratings per episode, grouped/backfilled viewings, favourites without a list status.
ALTER TABLE "Episode" ADD COLUMN "communityRating" DOUBLE PRECISION;
ALTER TABLE "Episode" ADD COLUMN "voteCount" INTEGER;
ALTER TABLE "Episode" ADD CONSTRAINT "episode_rating_values" CHECK (
  ("communityRating" IS NULL OR "communityRating" BETWEEN 0 AND 100) AND ("voteCount" IS NULL OR "voteCount" >= 0)
);

-- Viewings logged together (e.g. progress 4 -> 7) share a batch; backfill marks catch-up logging
-- (series set to completed) so dated statistics can leave it out.
ALTER TABLE "WatchEvent" ADD COLUMN "batchId" UUID;
ALTER TABLE "WatchEvent" ADD COLUMN "backfill" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "WatchEvent_userId_batchId_idx" ON "WatchEvent"("userId", "batchId");

-- A favourite no longer forces a list status: NULL status = favourite only.
ALTER TABLE "UserMediaEntry" ALTER COLUMN "status" DROP NOT NULL;
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "entry_status_or_favorite" CHECK ("status" IS NOT NULL OR "favorite");
