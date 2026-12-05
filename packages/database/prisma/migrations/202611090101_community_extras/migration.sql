-- Community extras: bookmarks, polls and @-mention notices. Existing data is untouched.
ALTER TYPE "NotificationType" ADD VALUE 'MENTION';
ALTER TABLE "User" ALTER COLUMN "notificationSettings" SET DEFAULT '{"FRIEND_REQUEST":{"app":true,"email":false},"FRIEND_ACCEPTED":{"app":true,"email":false},"FOLLOW":{"app":true,"email":false},"POST_REPLY":{"app":true,"email":false},"COMMENT_REPLY":{"app":true,"email":false},"MENTION":{"app":true,"email":false}}';

CREATE TABLE "CommunitySave" (
  "userId" UUID NOT NULL,
  "postId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunitySave_pkey" PRIMARY KEY ("userId", "postId")
);
CREATE INDEX "CommunitySave_userId_createdAt_idx" ON "CommunitySave"("userId", "createdAt" DESC);

CREATE TABLE "CommunityPoll" (
  "postId" UUID NOT NULL,
  "closesAt" TIMESTAMPTZ(3),
  CONSTRAINT "CommunityPoll_pkey" PRIMARY KEY ("postId")
);

CREATE TABLE "CommunityPollOption" (
  "id" UUID NOT NULL,
  "postId" UUID NOT NULL,
  "position" INTEGER NOT NULL,
  "label" VARCHAR(80) NOT NULL,
  CONSTRAINT "CommunityPollOption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommunityPollOption_position" CHECK ("position" BETWEEN 0 AND 5)
);
CREATE UNIQUE INDEX "CommunityPollOption_postId_position_key" ON "CommunityPollOption"("postId", "position");

CREATE TABLE "CommunityPollVote" (
  "postId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "optionId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommunityPollVote_pkey" PRIMARY KEY ("postId", "userId")
);
CREATE INDEX "CommunityPollVote_optionId_idx" ON "CommunityPollVote"("optionId");

ALTER TABLE "CommunitySave" ADD CONSTRAINT "CommunitySave_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunitySave" ADD CONSTRAINT "CommunitySave_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPoll" ADD CONSTRAINT "CommunityPoll_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPollOption" ADD CONSTRAINT "CommunityPollOption_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPoll"("postId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPollVote" ADD CONSTRAINT "CommunityPollVote_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPoll"("postId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPollVote" ADD CONSTRAINT "CommunityPollVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CommunityPollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommunityPollVote" ADD CONSTRAINT "CommunityPollVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
