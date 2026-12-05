-- Notifications (in-app and optional e-mail), friend requests that can be declined quietly,
-- and the two user fields e-mail delivery needs. Existing rows keep their current meaning.
CREATE TYPE "NotificationType" AS ENUM ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'FOLLOW');

ALTER TABLE "User" ADD COLUMN "email" VARCHAR(254);
ALTER TABLE "User" ADD COLUMN "locale" VARCHAR(5) NOT NULL DEFAULT 'de';
ALTER TABLE "User" ADD COLUMN "notificationSettings" JSONB NOT NULL DEFAULT '{"FRIEND_REQUEST":{"app":true,"email":false},"FRIEND_ACCEPTED":{"app":true,"email":false},"FOLLOW":{"app":true,"email":false}}';
ALTER TABLE "User" ADD CONSTRAINT "User_locale_check" CHECK ("locale" IN ('de', 'en', 'fr', 'es', 'it'));

ALTER TABLE "Friendship" ADD COLUMN "declinedAt" TIMESTAMPTZ(3);
-- A friendship is either open, accepted or declined, never accepted and declined at once.
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_state_check" CHECK ("acceptedAt" IS NULL OR "declinedAt" IS NULL);

CREATE TABLE "Notification" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "type" "NotificationType" NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMPTZ(3),
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Notification_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Notification_not_self" CHECK ("userId" <> "actorId")
);
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt" DESC);
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");
CREATE INDEX "Notification_actorId_idx" ON "Notification"("actorId");
