-- Titles friends sent to someone: a small inbox that outlives the 90-day notification history.
CREATE TABLE "MediaRecommendation" (
  "id" UUID NOT NULL PRIMARY KEY,
  "recipientId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "senderId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "message" VARCHAR(300) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "dismissedAt" TIMESTAMPTZ(3)
);
CREATE INDEX "MediaRecommendation_recipientId_dismissedAt_createdAt_idx"
  ON "MediaRecommendation" ("recipientId", "dismissedAt", "createdAt" DESC);
CREATE INDEX "MediaRecommendation_senderId_idx" ON "MediaRecommendation" ("senderId");
CREATE INDEX "MediaRecommendation_mediaId_idx" ON "MediaRecommendation" ("mediaId");

-- Titles already shared before this table existed.
INSERT INTO "MediaRecommendation" ("id", "recipientId", "senderId", "mediaId", "message", "createdAt")
SELECT gen_random_uuid(), n."userId", n."actorId", n."mediaId", coalesce(n."message", ''), n."createdAt"
FROM "Notification" n
WHERE n."type" = 'SHARED' AND n."mediaId" IS NOT NULL AND n."actorId" IS NOT NULL;
