-- Profile verification: people of public interest (creators, critics, film professionals,
-- organisations) ask for a verified badge. A request carries a reason, links to their official
-- channels and a proof code they place on one of them. One admin or two moderators decide; an
-- admin can revoke a verification later.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'VERIFICATION';

CREATE TABLE "VerificationRequest" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
  "category" VARCHAR(16) NOT NULL,
  "publicName" VARCHAR(60) NOT NULL,
  "reason" VARCHAR(2000) NOT NULL,
  "links" JSONB NOT NULL DEFAULT '[]',
  "proofUrl" VARCHAR(300) NOT NULL,
  "code" VARCHAR(24) NOT NULL,
  "showLinks" BOOLEAN NOT NULL DEFAULT true,
  "decisionReason" VARCHAR(500),
  "decidedById" UUID,
  "decidedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VerificationRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VerificationRequest_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VerificationRequest_decidedById_fkey" FOREIGN KEY ("decidedById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "VerificationRequest_status_check"
    CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'REVOKED')),
  CONSTRAINT "VerificationRequest_category_check"
    CHECK ("category" IN ('CREATOR', 'CRITIC', 'INDUSTRY', 'ORGANIZATION', 'PUBLIC_FIGURE'))
);
CREATE INDEX "VerificationRequest_status_createdAt_idx"
  ON "VerificationRequest"("status", "createdAt");
CREATE INDEX "VerificationRequest_userId_createdAt_idx"
  ON "VerificationRequest"("userId", "createdAt" DESC);
-- At most one open request and one active verification per person.
CREATE UNIQUE INDEX "VerificationRequest_one_pending"
  ON "VerificationRequest"("userId") WHERE "status" = 'PENDING';
CREATE UNIQUE INDEX "VerificationRequest_one_approved"
  ON "VerificationRequest"("userId") WHERE "status" = 'APPROVED';

CREATE TABLE "VerificationVote" (
  "id" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "reviewerId" UUID NOT NULL,
  "verdict" VARCHAR(8) NOT NULL,
  "admin" BOOLEAN NOT NULL DEFAULT false,
  "codeConfirmed" BOOLEAN NOT NULL DEFAULT false,
  "comment" VARCHAR(500) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VerificationVote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VerificationVote_requestId_fkey" FOREIGN KEY ("requestId")
    REFERENCES "VerificationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VerificationVote_reviewerId_fkey" FOREIGN KEY ("reviewerId")
    REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VerificationVote_verdict_check" CHECK ("verdict" IN ('APPROVE', 'REJECT')),
  -- An approval always states that the proof code was found on the given channel.
  CONSTRAINT "VerificationVote_code_check" CHECK ("verdict" <> 'APPROVE' OR "codeConfirmed")
);
CREATE UNIQUE INDEX "VerificationVote_requestId_reviewerId_key"
  ON "VerificationVote"("requestId", "reviewerId");
CREATE INDEX "VerificationVote_reviewerId_idx" ON "VerificationVote"("reviewerId");

ALTER TABLE "Notification"
  ADD COLUMN "verificationEvent" VARCHAR(8),
  ADD CONSTRAINT "Notification_verificationEvent_check"
    CHECK ("verificationEvent" IS NULL OR "verificationEvent" IN ('APPROVED', 'REJECTED', 'REVOKED'));
