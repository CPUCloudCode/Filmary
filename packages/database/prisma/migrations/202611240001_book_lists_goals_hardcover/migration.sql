-- 0.15: book lists, reading goals and the Hardcover account connection (OAuth + sync).
ALTER TABLE "BookEntry"
  ADD COLUMN "hardcoverUserBookId" INTEGER,
  ADD COLUMN "hardcoverSyncedAt" TIMESTAMPTZ(3);
CREATE UNIQUE INDEX "BookEntry_hardcoverUserBookId_key" ON "BookEntry"("hardcoverUserBookId");
ALTER TABLE "BookReview" ADD COLUMN "hardcoverSyncedAt" TIMESTAMPTZ(3);

CREATE TABLE "BookList" (
  "id" UUID NOT NULL,
  "ownerId" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
  "ranked" BOOLEAN NOT NULL DEFAULT false,
  "hardcoverListId" INTEGER,
  "hardcoverSnapshot" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "hardcoverSyncedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookList_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookList_values_check" CHECK (
    length(trim("name")) BETWEEN 1 AND 120 AND length("description") <= 2000)
);
CREATE UNIQUE INDEX "BookList_hardcoverListId_key" ON "BookList"("hardcoverListId");
CREATE INDEX "BookList_ownerId_updatedAt_idx" ON "BookList"("ownerId", "updatedAt" DESC);
ALTER TABLE "BookList" ADD CONSTRAINT "BookList_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BookListItem" (
  "listId" UUID NOT NULL,
  "workId" UUID NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT NOT NULL DEFAULT '',
  "addedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookListItem_pkey" PRIMARY KEY ("listId", "workId"),
  CONSTRAINT "BookListItem_values_check" CHECK ("position" >= 0 AND length("note") <= 500)
);
CREATE INDEX "BookListItem_workId_idx" ON "BookListItem"("workId");
ALTER TABLE "BookListItem" ADD CONSTRAINT "BookListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "BookList"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookListItem" ADD CONSTRAINT "BookListItem_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "BookGoal" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "metric" VARCHAR(8) NOT NULL,
  "target" INTEGER NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "startDate" DATE NOT NULL,
  "endDate" DATE NOT NULL,
  "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
  "hardcoverGoalId" INTEGER,
  "hardcoverSyncedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookGoal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookGoal_values_check" CHECK (
    "metric" IN ('BOOKS','PAGES') AND "target" BETWEEN 1 AND 1000000
    AND "endDate" >= "startDate" AND length(trim("title")) BETWEEN 1 AND 120)
);
CREATE UNIQUE INDEX "BookGoal_hardcoverGoalId_key" ON "BookGoal"("hardcoverGoalId");
CREATE INDEX "BookGoal_userId_endDate_idx" ON "BookGoal"("userId", "endDate" DESC);
ALTER TABLE "BookGoal" ADD CONSTRAINT "BookGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "HardcoverConnection" (
  "userId" UUID NOT NULL,
  "hardcoverUserId" INTEGER NOT NULL,
  "username" VARCHAR(100) NOT NULL,
  "avatarUrl" VARCHAR(1000),
  "roles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "showBadge" BOOLEAN NOT NULL DEFAULT true,
  "accessToken" TEXT NOT NULL,
  "refreshToken" TEXT,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "mode" VARCHAR(16) NOT NULL DEFAULT 'IMPORT',
  "schedule" VARCHAR(16) NOT NULL DEFAULT 'AUTO',
  "syncReviews" BOOLEAN NOT NULL DEFAULT true,
  "syncLists" BOOLEAN NOT NULL DEFAULT true,
  "syncGoals" BOOLEAN NOT NULL DEFAULT true,
  "syncFollows" BOOLEAN NOT NULL DEFAULT true,
  "followSnapshot" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "lastSyncAt" TIMESTAMPTZ(3),
  "lastSyncStatus" VARCHAR(16),
  "lastSyncSummary" JSONB NOT NULL DEFAULT '{}',
  "lastError" VARCHAR(500),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HardcoverConnection_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "HardcoverConnection_values_check" CHECK (
    "mode" IN ('OFF','IMPORT','TWO_WAY') AND "schedule" IN ('MANUAL','AUTO')
    AND "hardcoverUserId" > 0 AND jsonb_typeof("lastSyncSummary") = 'object'
    AND ("lastSyncStatus" IS NULL OR "lastSyncStatus" IN ('OK','PARTIAL','FAILED')))
);
CREATE UNIQUE INDEX "HardcoverConnection_hardcoverUserId_key" ON "HardcoverConnection"("hardcoverUserId");
CREATE INDEX "HardcoverConnection_schedule_lastSyncAt_idx" ON "HardcoverConnection"("schedule", "lastSyncAt");
ALTER TABLE "HardcoverConnection" ADD CONSTRAINT "HardcoverConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Full account export: lists, goals and the connection (never the encrypted tokens).
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_book_lists;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; lists jsonb; items jsonb; goals jsonb; connection jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_book_lists(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l."createdAt"), '[]') INTO lists
    FROM public."BookList" l WHERE l."ownerId" = owner_id;
  SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i."addedAt"), '[]') INTO items
    FROM public."BookListItem" i JOIN public."BookList" l ON l.id = i."listId" WHERE l."ownerId" = owner_id;
  SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g."createdAt"), '[]') INTO goals
    FROM public."BookGoal" g WHERE g."userId" = owner_id;
  SELECT to_jsonb(c) - 'accessToken' - 'refreshToken' INTO connection
    FROM public."HardcoverConnection" c WHERE c."userId" = owner_id;
  RETURN result || jsonb_build_object('BookList', lists, 'BookListItem', items,
    'BookGoal', goals, 'HardcoverConnection', coalesce(connection, 'null'::jsonb));
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_book_lists(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
