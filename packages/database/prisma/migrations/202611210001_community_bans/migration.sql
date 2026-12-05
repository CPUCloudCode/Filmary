-- Community bans: moderators exclude people permanently or for a limited time.
CREATE TABLE "CommunityBan" (
  "communityId" UUID NOT NULL REFERENCES "Community"("id") ON DELETE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "reason" VARCHAR(300) NOT NULL DEFAULT '',
  "until" TIMESTAMPTZ(3),
  "createdById" UUID REFERENCES "User"("id") ON DELETE SET NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "CommunityBan_pkey" PRIMARY KEY ("communityId", "userId")
);
CREATE INDEX "CommunityBan_userId_idx" ON "CommunityBan" ("userId");
CREATE INDEX "CommunityBan_createdById_idx" ON "CommunityBan" ("createdById");
