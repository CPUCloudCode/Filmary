-- CreateEnum
CREATE TYPE "DeveloperEnvironment" AS ENUM ('DEV', 'PROD');

-- CreateEnum
CREATE TYPE "DeveloperClientType" AS ENUM ('PUBLIC', 'CONFIDENTIAL');

-- CreateTable
CREATE TABLE "DeveloperClient" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "environment" "DeveloperEnvironment" NOT NULL,
    "type" "DeveloperClientType" NOT NULL,
    "redirectUris" TEXT[],
    "scopes" TEXT[],
    "secretHash" VARCHAR(43),
    "configurationVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeveloperClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeveloperTester" (
    "clientId" UUID NOT NULL,
    "slot" SMALLINT NOT NULL,
    "userId" UUID,
    "inviteHash" VARCHAR(43),
    "inviteExpiresAt" TIMESTAMPTZ(3),

    CONSTRAINT "DeveloperTester_pkey" PRIMARY KEY ("clientId","slot"),
    CONSTRAINT "DeveloperTester_slot_check" CHECK ("slot" BETWEEN 1 AND 9),
    CONSTRAINT "DeveloperTester_membership_check" CHECK (
      ("userId" IS NULL AND "inviteHash" IS NOT NULL AND "inviteExpiresAt" IS NOT NULL)
      OR ("userId" IS NOT NULL AND "inviteHash" IS NULL AND "inviteExpiresAt" IS NULL)
    )
);

-- CreateTable
CREATE TABLE "DeveloperGrant" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "scopes" TEXT[],
    "redirectUri" TEXT NOT NULL,
    "challenge" VARCHAR(43) NOT NULL,
    "codeHash" VARCHAR(43) NOT NULL,
    "codeExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "codeUsed" BOOLEAN NOT NULL DEFAULT false,
    "accessHash" VARCHAR(43),
    "accessExpiresAt" TIMESTAMPTZ(3),
    "refreshHash" VARCHAR(43),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeveloperGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeveloperSpentRefreshToken" (
    "hash" VARCHAR(43) NOT NULL,
    "grantId" UUID NOT NULL,

    CONSTRAINT "DeveloperSpentRefreshToken_pkey" PRIMARY KEY ("hash")
);

-- CreateIndex
CREATE INDEX "DeveloperClient_ownerId_idx" ON "DeveloperClient"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "DeveloperTester_inviteHash_key" ON "DeveloperTester"("inviteHash");

-- CreateIndex
CREATE INDEX "DeveloperTester_userId_idx" ON "DeveloperTester"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DeveloperTester_clientId_userId_key" ON "DeveloperTester"("clientId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "DeveloperGrant_codeHash_key" ON "DeveloperGrant"("codeHash");

-- CreateIndex
CREATE UNIQUE INDEX "DeveloperGrant_accessHash_key" ON "DeveloperGrant"("accessHash");

-- CreateIndex
CREATE UNIQUE INDEX "DeveloperGrant_refreshHash_key" ON "DeveloperGrant"("refreshHash");

-- CreateIndex
CREATE INDEX "DeveloperGrant_clientId_userId_createdAt_idx" ON "DeveloperGrant"("clientId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "DeveloperGrant_userId_expiresAt_idx" ON "DeveloperGrant"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "DeveloperGrant_expiresAt_idx" ON "DeveloperGrant"("expiresAt");

-- CreateIndex
CREATE INDEX "DeveloperSpentRefreshToken_grantId_idx" ON "DeveloperSpentRefreshToken"("grantId");

-- AddForeignKey
ALTER TABLE "DeveloperClient" ADD CONSTRAINT "DeveloperClient_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeveloperTester" ADD CONSTRAINT "DeveloperTester_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "DeveloperClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeveloperTester" ADD CONSTRAINT "DeveloperTester_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeveloperGrant" ADD CONSTRAINT "DeveloperGrant_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "DeveloperClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeveloperGrant" ADD CONSTRAINT "DeveloperGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeveloperSpentRefreshToken" ADD CONSTRAINT "DeveloperSpentRefreshToken_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "DeveloperGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
