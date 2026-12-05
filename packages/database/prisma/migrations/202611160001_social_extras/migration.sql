-- Watching together: private companions of an own library entry (friends and free names).
ALTER TABLE "UserMediaEntry"
  ADD COLUMN "withFriends" UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN "withNames" VARCHAR(40)[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "UserMediaEntry_companions_check"
    CHECK (cardinality("withFriends") <= 20 AND cardinality("withNames") <= 20);
CREATE INDEX "UserMediaEntry_withFriends_idx" ON "UserMediaEntry" USING GIN ("withFriends");

-- Emoji reactions on activity (a viewing group or a list status change of someone else).
CREATE TABLE "ActivityReaction" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "watchEventId" UUID REFERENCES "WatchEvent"("id") ON DELETE CASCADE,
  "listActivityId" UUID REFERENCES "ListActivity"("id") ON DELETE CASCADE,
  "reaction" VARCHAR(8) NOT NULL
    CHECK ("reaction" IN ('heart', 'laugh', 'wow', 'sad', 'fire', 'eyes')),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "ActivityReaction_target_check" CHECK (num_nonnulls("watchEventId", "listActivityId") = 1),
  CONSTRAINT "ActivityReaction_self_check" CHECK ("userId" <> "ownerId")
);
CREATE UNIQUE INDEX "ActivityReaction_watch_key"
  ON "ActivityReaction" ("watchEventId", "userId", "reaction") WHERE "watchEventId" IS NOT NULL;
CREATE UNIQUE INDEX "ActivityReaction_list_key"
  ON "ActivityReaction" ("listActivityId", "userId", "reaction") WHERE "listActivityId" IS NOT NULL;
CREATE INDEX "ActivityReaction_userId_idx" ON "ActivityReaction" ("userId");
CREATE INDEX "ActivityReaction_ownerId_idx" ON "ActivityReaction" ("ownerId");

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ACTIVITY_REACTION';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'COMMUNITY_REQUEST';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'COMMUNITY_ACCEPTED';
ALTER TABLE "Notification"
  ADD COLUMN "activityId" UUID,
  ADD COLUMN "reactionCount" INTEGER,
  ADD COLUMN "communityId" UUID REFERENCES "Community"("id") ON DELETE CASCADE;
CREATE INDEX "Notification_communityId_idx" ON "Notification" ("communityId");
CREATE INDEX "Notification_activityId_idx" ON "Notification" ("userId", "activityId");

-- Communities: type, own tags, language, access (open, password or on request).
ALTER TABLE "Community"
  ADD COLUMN "kind" VARCHAR(12) NOT NULL DEFAULT 'GENERAL'
    CHECK ("kind" IN ('GENERAL', 'TITLE', 'GENRE', 'CLUB', 'REGION')),
  ADD COLUMN "tags" VARCHAR(32)[] NOT NULL DEFAULT '{}' CHECK (cardinality("tags") <= 8),
  ADD COLUMN "language" VARCHAR(5),
  ADD COLUMN "access" VARCHAR(10) NOT NULL DEFAULT 'OPEN'
    CHECK ("access" IN ('OPEN', 'PASSWORD', 'REQUEST')),
  ADD COLUMN "passwordHash" VARCHAR(200),
  ADD CONSTRAINT "Community_password_check"
    CHECK (("access" = 'PASSWORD') = ("passwordHash" IS NOT NULL));
CREATE INDEX "Community_tags_idx" ON "Community" USING GIN ("tags");
CREATE INDEX "Community_kind_idx" ON "Community" ("kind");

-- Requests to join a community "on request"; declined ones block new requests for a while.
CREATE TABLE "CommunityJoinRequest" (
  "communityId" UUID NOT NULL REFERENCES "Community"("id") ON DELETE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "message" VARCHAR(500) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "declinedAt" TIMESTAMPTZ(3),
  PRIMARY KEY ("communityId", "userId")
);
CREATE INDEX "CommunityJoinRequest_userId_idx" ON "CommunityJoinRequest" ("userId");
