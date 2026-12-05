CREATE TABLE "Review" (
  "id" UUID NOT NULL, "authorId" UUID NOT NULL, "mediaId" UUID NOT NULL,
  "title" VARCHAR(120) NOT NULL, "body" VARCHAR(12000) NOT NULL,
  "spoiler" BOOLEAN NOT NULL DEFAULT false, "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
  "published" BOOLEAN NOT NULL DEFAULT false, "publishedAt" TIMESTAMPTZ(3), "hiddenAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Review_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Review_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Review_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Review_content_check" CHECK (length(trim("title")) > 0 AND length(trim("body")) > 0 AND (NOT "published" OR (length(trim("body")) >= 80 AND "publishedAt" IS NOT NULL)))
);
CREATE UNIQUE INDEX "Review_authorId_mediaId_key" ON "Review"("authorId", "mediaId");
CREATE INDEX "Review_mediaId_published_createdAt_id_idx" ON "Review"("mediaId", "published", "createdAt" DESC, "id");
CREATE INDEX "Review_authorId_createdAt_id_idx" ON "Review"("authorId", "createdAt" DESC, "id");
CREATE TABLE "ReviewLike" (
  "reviewId" UUID NOT NULL, "userId" UUID NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewLike_pkey" PRIMARY KEY ("reviewId", "userId"),
  CONSTRAINT "ReviewLike_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "ReviewComment" (
  "id" UUID NOT NULL, "reviewId" UUID NOT NULL, "authorId" UUID NOT NULL,
  "body" VARCHAR(2000) NOT NULL, "spoiler" BOOLEAN NOT NULL DEFAULT false, "hiddenAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ReviewComment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReviewComment_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewComment_content_check" CHECK (length(trim("body")) > 0)
);
CREATE INDEX "ReviewComment_reviewId_createdAt_id_idx" ON "ReviewComment"("reviewId", "createdAt", "id");
CREATE TABLE "ReviewReport" (
  "id" UUID NOT NULL, "reviewId" UUID NOT NULL, "commentId" UUID, "reporterId" UUID NOT NULL,
  "targetKey" VARCHAR(44) NOT NULL, "reason" VARCHAR(1000) NOT NULL, "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "resolvedAt" TIMESTAMPTZ(3),
  CONSTRAINT "ReviewReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReviewReport_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "ReviewComment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReviewReport_status_check" CHECK ("status" IN ('OPEN', 'ACTIONED', 'DISMISSED')),
  CONSTRAINT "ReviewReport_reason_check" CHECK (length(trim("reason")) >= 5)
);
CREATE UNIQUE INDEX "ReviewReport_reporterId_targetKey_key" ON "ReviewReport"("reporterId", "targetKey");
CREATE INDEX "ReviewReport_status_createdAt_idx" ON "ReviewReport"("status", "createdAt");
