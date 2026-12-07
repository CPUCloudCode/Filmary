-- Trakt account connection for imports on request. Tokens are encrypted by the API.
CREATE TABLE "TraktConnection" (
  "userId" UUID NOT NULL,
  "traktUserId" VARCHAR(64) NOT NULL,
  "username" VARCHAR(100) NOT NULL,
  "accessToken" TEXT NOT NULL,
  "refreshToken" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "lastImportAt" TIMESTAMPTZ(3),
  "lastTransferId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TraktConnection_pkey" PRIMARY KEY ("userId")
);
CREATE UNIQUE INDEX "TraktConnection_traktUserId_key" ON "TraktConnection"("traktUserId");
ALTER TABLE "TraktConnection" ADD CONSTRAINT "TraktConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
