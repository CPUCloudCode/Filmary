CREATE TABLE "ReviewCommentVote" (
  "commentId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewCommentVote_pkey" PRIMARY KEY ("commentId", "userId"),
  CONSTRAINT "ReviewCommentVote_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "ReviewComment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewCommentVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ReviewCommentVote_userId_idx" ON "ReviewCommentVote"("userId");
