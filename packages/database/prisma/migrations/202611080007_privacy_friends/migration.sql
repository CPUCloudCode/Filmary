-- Existing account and entry visibility choices remain unchanged.
ALTER TABLE "User" ALTER COLUMN "visibility" SET DEFAULT 'PUBLIC';
ALTER TABLE "User" ADD COLUMN "privacy" JSONB NOT NULL DEFAULT '{"library":"PUBLIC","stats":"PUBLIC","activity":"PUBLIC","favorites":"PUBLIC","lists":"PUBLIC","social":"PUBLIC"}';
ALTER TABLE "User" ADD COLUMN "quickAdd" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "Friendship" (
  "id" UUID NOT NULL,
  "pairKey" TEXT NOT NULL,
  "requesterId" UUID NOT NULL,
  "recipientId" UUID NOT NULL,
  "acceptedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Friendship_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Friendship_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Friendship_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Friendship_distinct_users" CHECK ("requesterId" <> "recipientId")
);
CREATE UNIQUE INDEX "Friendship_pairKey_key" ON "Friendship"("pairKey");
CREATE INDEX "Friendship_requesterId_acceptedAt_idx" ON "Friendship"("requesterId", "acceptedAt");
CREATE INDEX "Friendship_recipientId_acceptedAt_idx" ON "Friendship"("recipientId", "acceptedAt");
