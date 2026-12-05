-- Community: channels (c/slug), threads, nested comments, votes, references to titles/people,
-- reports and reply notifications. Existing data is untouched.
CREATE TYPE "CommunityRole" AS ENUM ('OWNER', 'MODERATOR', 'MEMBER');
CREATE TYPE "PostFlair" AS ENUM ('DISCUSSION', 'QUESTION', 'IDEA', 'RECOMMENDATION', 'NEWS');
ALTER TYPE "NotificationType" ADD VALUE 'POST_REPLY';
ALTER TYPE "NotificationType" ADD VALUE 'COMMENT_REPLY';

CREATE TABLE "Community" (
  "id" UUID NOT NULL,
  "slug" VARCHAR(24) NOT NULL,
  "name" VARCHAR(60) NOT NULL,
  "description" VARCHAR(500) NOT NULL DEFAULT '',
  "rules" VARCHAR(3000) NOT NULL DEFAULT '',
  "accent" VARCHAR(16) NOT NULL DEFAULT 'violet',
  "creatorId" UUID,
  "memberCount" INTEGER NOT NULL DEFAULT 0,
  "postCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Community_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Community_slug_format" CHECK ("slug" ~ '^[a-z0-9][a-z0-9_]{2,23}$'),
  CONSTRAINT "Community_counts" CHECK ("memberCount" >= 0 AND "postCount" >= 0)
);
CREATE UNIQUE INDEX "Community_slug_key" ON "Community"("slug");
CREATE INDEX "Community_memberCount_idx" ON "Community"("memberCount" DESC);
CREATE INDEX "Community_createdAt_idx" ON "Community"("createdAt" DESC);

CREATE TABLE "CommunityMember" (
  "communityId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "role" "CommunityRole" NOT NULL DEFAULT 'MEMBER',
  "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityMember_pkey" PRIMARY KEY ("communityId", "userId")
);
CREATE INDEX "CommunityMember_userId_idx" ON "CommunityMember"("userId");

CREATE TABLE "CommunityPost" (
  "id" UUID NOT NULL,
  "communityId" UUID NOT NULL,
  "authorId" UUID,
  "title" VARCHAR(200) NOT NULL,
  "body" VARCHAR(20000) NOT NULL DEFAULT '',
  "flair" "PostFlair" NOT NULL DEFAULT 'DISCUSSION',
  "spoiler" BOOLEAN NOT NULL DEFAULT false,
  "score" INTEGER NOT NULL DEFAULT 0,
  "upvotes" INTEGER NOT NULL DEFAULT 0,
  "commentCount" INTEGER NOT NULL DEFAULT 0,
  "pinnedAt" TIMESTAMPTZ(3),
  "lockedAt" TIMESTAMPTZ(3),
  "deletedAt" TIMESTAMPTZ(3),
  "removedAt" TIMESTAMPTZ(3),
  "editedAt" TIMESTAMPTZ(3),
  "lastActivityAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityPost_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommunityPost_counts" CHECK ("upvotes" >= 0 AND "commentCount" >= 0)
);
CREATE INDEX "CommunityPost_communityId_createdAt_idx" ON "CommunityPost"("communityId", "createdAt" DESC);
CREATE INDEX "CommunityPost_createdAt_idx" ON "CommunityPost"("createdAt" DESC);
CREATE INDEX "CommunityPost_authorId_createdAt_idx" ON "CommunityPost"("authorId", "createdAt" DESC);

CREATE TABLE "CommunityComment" (
  "id" UUID NOT NULL,
  "postId" UUID NOT NULL,
  "parentId" UUID,
  "authorId" UUID,
  "body" VARCHAR(10000) NOT NULL,
  "depth" INTEGER NOT NULL DEFAULT 0,
  "score" INTEGER NOT NULL DEFAULT 0,
  "upvotes" INTEGER NOT NULL DEFAULT 0,
  "deletedAt" TIMESTAMPTZ(3),
  "removedAt" TIMESTAMPTZ(3),
  "editedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityComment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommunityComment_depth" CHECK ("depth" >= 0 AND "upvotes" >= 0),
  CONSTRAINT "CommunityComment_not_own_parent" CHECK ("parentId" IS NULL OR "parentId" <> "id")
);
CREATE INDEX "CommunityComment_postId_createdAt_idx" ON "CommunityComment"("postId", "createdAt");
CREATE INDEX "CommunityComment_parentId_idx" ON "CommunityComment"("parentId");
CREATE INDEX "CommunityComment_authorId_createdAt_idx" ON "CommunityComment"("authorId", "createdAt" DESC);

CREATE TABLE "CommunityPostVote" (
  "postId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "value" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityPostVote_pkey" PRIMARY KEY ("postId", "userId"),
  CONSTRAINT "CommunityPostVote_value" CHECK ("value" IN (-1, 1))
);
CREATE INDEX "CommunityPostVote_userId_idx" ON "CommunityPostVote"("userId");

CREATE TABLE "CommunityCommentVote" (
  "commentId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "value" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityCommentVote_pkey" PRIMARY KEY ("commentId", "userId"),
  CONSTRAINT "CommunityCommentVote_value" CHECK ("value" IN (-1, 1))
);
CREATE INDEX "CommunityCommentVote_userId_idx" ON "CommunityCommentVote"("userId");

CREATE TABLE "CommunityReference" (
  "id" UUID NOT NULL,
  "communityId" UUID,
  "postId" UUID,
  "position" INTEGER NOT NULL DEFAULT 0,
  "mediaId" UUID,
  "personTmdbId" VARCHAR(12),
  "personName" VARCHAR(120),
  "personImage" VARCHAR(200),
  CONSTRAINT "CommunityReference_pkey" PRIMARY KEY ("id"),
  -- Belongs to exactly one channel or post and points at exactly one title or person.
  CONSTRAINT "CommunityReference_owner" CHECK (("communityId" IS NULL) <> ("postId" IS NULL)),
  CONSTRAINT "CommunityReference_target" CHECK (
    ("mediaId" IS NOT NULL AND "personTmdbId" IS NULL)
    OR ("mediaId" IS NULL AND "personTmdbId" IS NOT NULL AND "personName" IS NOT NULL)
  )
);
CREATE INDEX "CommunityReference_mediaId_idx" ON "CommunityReference"("mediaId");
CREATE INDEX "CommunityReference_personTmdbId_idx" ON "CommunityReference"("personTmdbId");
CREATE INDEX "CommunityReference_postId_idx" ON "CommunityReference"("postId");
CREATE INDEX "CommunityReference_communityId_idx" ON "CommunityReference"("communityId");

CREATE TABLE "CommunityReport" (
  "id" UUID NOT NULL,
  "communityId" UUID NOT NULL,
  "postId" UUID,
  "commentId" UUID,
  "reporterId" UUID NOT NULL,
  "targetKey" VARCHAR(52) NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMPTZ(3),
  CONSTRAINT "CommunityReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommunityReport_status" CHECK ("status" IN ('OPEN', 'RESOLVED', 'DISMISSED'))
);
CREATE UNIQUE INDEX "CommunityReport_reporterId_targetKey_key" ON "CommunityReport"("reporterId", "targetKey");
CREATE INDEX "CommunityReport_communityId_status_createdAt_idx" ON "CommunityReport"("communityId", "status", "createdAt");

ALTER TABLE "Community" ADD CONSTRAINT "Community_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommunityMember" ADD CONSTRAINT "CommunityMember_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityMember" ADD CONSTRAINT "CommunityMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPost" ADD CONSTRAINT "CommunityPost_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPost" ADD CONSTRAINT "CommunityPost_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommunityComment" ADD CONSTRAINT "CommunityComment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityComment" ADD CONSTRAINT "CommunityComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CommunityComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityComment" ADD CONSTRAINT "CommunityComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommunityPostVote" ADD CONSTRAINT "CommunityPostVote_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPostVote" ADD CONSTRAINT "CommunityPostVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityCommentVote" ADD CONSTRAINT "CommunityCommentVote_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CommunityComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityCommentVote" ADD CONSTRAINT "CommunityCommentVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityReference" ADD CONSTRAINT "CommunityReference_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityReference" ADD CONSTRAINT "CommunityReference_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityReference" ADD CONSTRAINT "CommunityReference_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CommunityReport" ADD CONSTRAINT "CommunityReport_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityReport" ADD CONSTRAINT "CommunityReport_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityReport" ADD CONSTRAINT "CommunityReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CommunityComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityReport" ADD CONSTRAINT "CommunityReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Reply notices point at the thread they are about.
ALTER TABLE "Notification" ADD COLUMN "postId" UUID;
ALTER TABLE "Notification" ADD COLUMN "commentId" UUID;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "CommunityComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "User" ALTER COLUMN "notificationSettings" SET DEFAULT '{"FRIEND_REQUEST":{"app":true,"email":false},"FRIEND_ACCEPTED":{"app":true,"email":false},"FOLLOW":{"app":true,"email":false},"POST_REPLY":{"app":true,"email":false},"COMMENT_REPLY":{"app":true,"email":false}}';
