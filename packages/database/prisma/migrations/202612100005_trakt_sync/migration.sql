-- Adjustable Trakt sync (history, ratings, watchlist, favourites) and per-account intervals for
-- automatic syncs of all connected services.
ALTER TABLE "TraktConnection"
  ADD COLUMN "mode" VARCHAR(16) NOT NULL DEFAULT 'IMPORT',
  ADD COLUMN "schedule" VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "intervalHours" SMALLINT NOT NULL DEFAULT 6,
  ADD COLUMN "syncHistory" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "syncRatings" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "syncWatchlist" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "syncFavorites" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "historyDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "ratingsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "watchlistDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "favoritesDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "initialPolicy" VARCHAR(16) NOT NULL DEFAULT 'MERGE',
  ADD COLUMN "conflictPolicy" VARCHAR(16) NOT NULL DEFAULT 'SKIP',
  ADD COLUMN "syncRemovals" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "needsReauth" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "historyCursor" TIMESTAMPTZ(3),
  ADD COLUMN "lastCompletedAt" TIMESTAMPTZ(3),
  ADD COLUMN "lastSyncAt" TIMESTAMPTZ(3),
  ADD COLUMN "lastSyncStatus" VARCHAR(16),
  ADD COLUMN "lastSyncSummary" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "lastError" VARCHAR(500),
  ADD CONSTRAINT "TraktConnection_intervalHours_check" CHECK ("intervalHours" IN (1, 3, 6, 12, 24));

ALTER TABLE "TmdbConnection" ADD COLUMN "intervalHours" SMALLINT NOT NULL DEFAULT 6,
  ADD CONSTRAINT "TmdbConnection_intervalHours_check" CHECK ("intervalHours" IN (1, 3, 6, 12, 24));
ALTER TABLE "HardcoverConnection" ADD COLUMN "intervalHours" SMALLINT NOT NULL DEFAULT 6,
  ADD CONSTRAINT "HardcoverConnection_intervalHours_check" CHECK ("intervalHours" IN (1, 3, 6, 12, 24));

CREATE TABLE "TraktSyncItem" (
  "userId" UUID NOT NULL,
  "mediaId" UUID NOT NULL,
  "snapshot" JSONB NOT NULL,
  CONSTRAINT "TraktSyncItem_pkey" PRIMARY KEY ("userId", "mediaId")
);
CREATE INDEX "TraktSyncItem_mediaId_idx" ON "TraktSyncItem"("mediaId");
ALTER TABLE "TraktSyncItem" ADD CONSTRAINT "TraktSyncItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "TraktConnection"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TraktSyncItem" ADD CONSTRAINT "TraktSyncItem_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TraktSyncRun" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "traktUserId" VARCHAR(64) NOT NULL,
  "settings" JSONB NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'PREPARING',
  "automatic" BOOLEAN NOT NULL DEFAULT false,
  "summary" JSONB NOT NULL DEFAULT '{}',
  "error" VARCHAR(500),
  "preparedAt" TIMESTAMPTZ(3),
  "historyUpload" BYTEA,
  "historyExport" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  "historyPresent" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  "historyReadAt" TIMESTAMPTZ(3),
  "progress" JSONB NOT NULL DEFAULT '{}',
  "transferId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TraktSyncRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TraktSyncRun_userId_createdAt_idx" ON "TraktSyncRun"("userId", "createdAt" DESC);
CREATE INDEX "TraktSyncRun_status_updatedAt_idx" ON "TraktSyncRun"("status", "updatedAt");
ALTER TABLE "TraktSyncRun" ADD CONSTRAINT "TraktSyncRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "TraktConnection"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
-- One prepared or running sync per account.
CREATE UNIQUE INDEX "TraktSyncRun_one_active" ON "TraktSyncRun"("userId")
  WHERE "status" IN ('PREPARING', 'PREVIEW', 'RUNNING');

CREATE TABLE "TraktSyncTask" (
  "id" UUID NOT NULL,
  "runId" UUID NOT NULL,
  "type" "MediaType" NOT NULL,
  "externalId" VARCHAR(24) NOT NULL,
  "title" TEXT NOT NULL,
  "plan" JSONB NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  "error" VARCHAR(500),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TraktSyncTask_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TraktSyncTask_runId_type_externalId_key" ON "TraktSyncTask"("runId", "type", "externalId");
CREATE INDEX "TraktSyncTask_runId_status_id_idx" ON "TraktSyncTask"("runId", "status", "id");
ALTER TABLE "TraktSyncTask" ADD CONSTRAINT "TraktSyncTask_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TraktSyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TraktHistoryExport" (
  "watchEventId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "result" VARCHAR(12) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TraktHistoryExport_pkey" PRIMARY KEY ("watchEventId"),
  CONSTRAINT "TraktHistoryExport_result_check" CHECK ("result" IN ('PUSHED', 'PRESENT', 'NOT_FOUND'))
);
CREATE INDEX "TraktHistoryExport_userId_idx" ON "TraktHistoryExport"("userId");
ALTER TABLE "TraktHistoryExport" ADD CONSTRAINT "TraktHistoryExport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "TraktConnection"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TraktHistoryExport" ADD CONSTRAINT "TraktHistoryExport_watchEventId_fkey" FOREIGN KEY ("watchEventId") REFERENCES "WatchEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
