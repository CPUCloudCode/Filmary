-- Personal access tokens for the developer API: read-only scopes, always expiring, hashed.
CREATE TABLE "DeveloperToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "scopes" TEXT[],
    "tokenHash" VARCHAR(43) NOT NULL,
    "hint" VARCHAR(8) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "lastUsedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeveloperToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeveloperToken_tokenHash_key" ON "DeveloperToken"("tokenHash");
CREATE INDEX "DeveloperToken_userId_createdAt_idx" ON "DeveloperToken"("userId", "createdAt");

ALTER TABLE "DeveloperToken" ADD CONSTRAINT "DeveloperToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
