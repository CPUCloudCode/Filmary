-- Sharing titles, communities and profiles with friends inside Taleshelf (in-app notice).
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SHARED';
ALTER TABLE "Notification"
  ADD COLUMN "message" VARCHAR(300),
  ADD COLUMN "sharedUserId" UUID REFERENCES "User"("id") ON DELETE CASCADE;
CREATE INDEX "Notification_sharedUserId_idx" ON "Notification" ("sharedUserId");
