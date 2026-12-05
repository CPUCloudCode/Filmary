-- Longer bios for image and video links; existing bios stay unchanged.
ALTER TABLE "User" ALTER COLUMN "bio" TYPE VARCHAR(5000);
-- First unlock date per milestone tier (tiers 1–7).
CREATE TABLE "UserMilestone" (
  "userId" UUID NOT NULL,
  "category" VARCHAR(24) NOT NULL,
  "tier" INTEGER NOT NULL,
  "unlockedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "UserMilestone_pkey" PRIMARY KEY ("userId", "category", "tier"),
  CONSTRAINT "UserMilestone_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserMilestone_tier_range" CHECK ("tier" BETWEEN 1 AND 7)
);
