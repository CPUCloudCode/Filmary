-- A community ban (or its early end) is now told to the person concerned, in the app only.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'COMMUNITY_BAN';
ALTER TABLE "Notification"
  ADD COLUMN "banEvent" VARCHAR(8),
  ADD COLUMN "banUntil" TIMESTAMPTZ(3),
  ADD CONSTRAINT "Notification_banEvent_check"
    CHECK ("banEvent" IS NULL OR "banEvent" IN ('BANNED', 'LIFTED'));
