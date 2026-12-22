CREATE TABLE "TmdbConnection" (
  "userId" UUID NOT NULL,
  "tmdbUserId" INTEGER NOT NULL,
  "username" VARCHAR(100) NOT NULL,
  "sessionToken" TEXT NOT NULL,
  "mode" VARCHAR(16) NOT NULL DEFAULT 'IMPORT',
  "schedule" VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
  "syncRatings" BOOLEAN NOT NULL DEFAULT true,
  "syncFavorites" BOOLEAN NOT NULL DEFAULT true,
  "syncWatchlist" BOOLEAN NOT NULL DEFAULT true,
  "lastSyncAt" TIMESTAMPTZ(3),
  "lastSyncStatus" VARCHAR(16),
  "lastSyncSummary" JSONB NOT NULL DEFAULT '{}',
  "lastError" VARCHAR(500),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TmdbConnection_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "TmdbConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TmdbConnection_mode_check" CHECK ("mode" IN ('OFF', 'IMPORT', 'TWO_WAY')),
  CONSTRAINT "TmdbConnection_schedule_check" CHECK ("schedule" IN ('MANUAL', 'AUTO'))
);
CREATE UNIQUE INDEX "TmdbConnection_tmdbUserId_key" ON "TmdbConnection"("tmdbUserId");
CREATE INDEX "TmdbConnection_schedule_lastSyncAt_idx" ON "TmdbConnection"("schedule", "lastSyncAt");
CREATE TABLE "TmdbSyncItem" (
  "userId" UUID NOT NULL,
  "mediaId" UUID NOT NULL,
  "snapshot" JSONB NOT NULL,
  CONSTRAINT "TmdbSyncItem_pkey" PRIMARY KEY ("userId", "mediaId"),
  CONSTRAINT "TmdbSyncItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "TmdbConnection"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TmdbSyncItem_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Include connection settings in the private account export; never export its session secret.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_tmdb;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; connection jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_tmdb(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT to_jsonb(c) - 'sessionToken' INTO connection
    FROM public."TmdbConnection" c WHERE c."userId" = owner_id;
  RETURN result || jsonb_build_object('TmdbConnection', coalesce(connection, 'null'::jsonb));
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_tmdb(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
