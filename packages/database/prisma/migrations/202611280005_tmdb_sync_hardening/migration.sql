ALTER TABLE "TmdbConnection"
  DROP CONSTRAINT "TmdbConnection_mode_check",
  ADD COLUMN "ratingsDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "favoritesDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "watchlistDirection" VARCHAR(16) NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN "initialPolicy" VARCHAR(16) NOT NULL DEFAULT 'MERGE',
  ADD COLUMN "conflictPolicy" VARCHAR(16) NOT NULL DEFAULT 'SKIP',
  ADD COLUMN "syncRemovals" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "importReviews" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "updateReviewDrafts" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "reviewLanguage" VARCHAR(5) NOT NULL DEFAULT 'de-DE',
  ADD COLUMN "showBadge" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "needsReauth" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lastCompletedAt" TIMESTAMPTZ(3),
  ADD CONSTRAINT "TmdbConnection_mode_check" CHECK (mode IN ('OFF','IMPORT','EXPORT','TWO_WAY')),
  ADD CONSTRAINT "TmdbConnection_initial_check" CHECK ("initialPolicy" IN ('MERGE','TALESHELF','TMDB')),
  ADD CONSTRAINT "TmdbConnection_conflict_check" CHECK ("conflictPolicy" IN ('TALESHELF','TMDB','SKIP')),
  ADD CONSTRAINT "TmdbConnection_directions_check" CHECK (
    "ratingsDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY') AND
    "favoritesDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY') AND
    "watchlistDirection" IN ('INHERIT','IMPORT','EXPORT','TWO_WAY'));
UPDATE "TmdbConnection" SET "lastCompletedAt" = "lastSyncAt" WHERE "lastSyncStatus" = 'OK';
CREATE TABLE "TmdbSyncRun" (
  id UUID NOT NULL, "userId" UUID NOT NULL, "tmdbUserId" INTEGER NOT NULL,
  settings JSONB NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'PREPARING',
  automatic BOOLEAN NOT NULL DEFAULT false, summary JSONB NOT NULL DEFAULT '{}', error VARCHAR(500), "preparedAt" TIMESTAMPTZ(3), "unavailableCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TmdbSyncRun_pkey" PRIMARY KEY (id),
  CONSTRAINT "TmdbSyncRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "TmdbConnection"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TmdbSyncRun_status_check" CHECK (status IN ('PREPARING','PREVIEW','RUNNING','COMPLETED','PARTIAL','FAILED','CANCELLED'))
);
CREATE INDEX "TmdbSyncRun_userId_createdAt_idx" ON "TmdbSyncRun"("userId", "createdAt" DESC);
CREATE INDEX "TmdbSyncRun_status_updatedAt_idx" ON "TmdbSyncRun"(status, "updatedAt");
CREATE UNIQUE INDEX "TmdbSyncRun_one_active" ON "TmdbSyncRun"("userId") WHERE status IN ('PREPARING','PREVIEW','RUNNING');
CREATE TABLE "TmdbSyncTask" (
  id UUID NOT NULL, "runId" UUID NOT NULL, type "MediaType" NOT NULL,
  "externalId" VARCHAR(24) NOT NULL, title TEXT NOT NULL, plan JSONB NOT NULL,
  progress JSONB NOT NULL DEFAULT '{}', status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0, error VARCHAR(500),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TmdbSyncTask_pkey" PRIMARY KEY (id),
  CONSTRAINT "TmdbSyncTask_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TmdbSyncRun"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TmdbSyncTask_status_check" CHECK (status IN ('PENDING','APPLIED','SKIPPED','CONFLICT','FAILED'))
);
CREATE UNIQUE INDEX "TmdbSyncTask_runId_type_externalId_key" ON "TmdbSyncTask"("runId",type,"externalId");
CREATE INDEX "TmdbSyncTask_runId_status_id_idx" ON "TmdbSyncTask"("runId",status,id);
-- Older baselines did not track which fields were enabled. Re-establish them conservatively.
UPDATE "TmdbSyncItem" SET snapshot = jsonb_set(snapshot, '{tracked}', '[]'::jsonb);
