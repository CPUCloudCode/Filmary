-- "Where was I?": private notes per series for getting back in after a break.
CREATE TABLE "SeriesBookmark" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "seasonNumber" INTEGER CHECK ("seasonNumber" > 0),
  "episodeNumber" INTEGER CHECK ("episodeNumber" > 0),
  "recap" VARCHAR(1000) NOT NULL DEFAULT '',
  "curious" VARCHAR(1000) NOT NULL DEFAULT '',
  "reason" VARCHAR(1000) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("userId", "mediaId"),
  CHECK (("seasonNumber" IS NULL) = ("episodeNumber" IS NULL))
);

-- Personal, revocable iCal link. Only the SHA-256 of the secret token is stored.
CREATE TABLE "CalendarFeed" (
  "userId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "tokenHash" CHAR(64) NOT NULL UNIQUE CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
  "includeMovies" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMPTZ(3)
);

-- Private account export: notes with their series title; the feed without its secret.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_comeback;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; rows jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_comeback(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('title', m.title)), '[]') INTO rows
    FROM public."SeriesBookmark" b JOIN public."Media" m ON m.id = b."mediaId"
    WHERE b."userId" = owner_id;
  result := result || jsonb_build_object('SeriesBookmark', rows);
  SELECT coalesce(jsonb_agg(to_jsonb(f) - 'tokenHash'), '[]') INTO rows
    FROM public."CalendarFeed" f WHERE "userId" = owner_id;
  RETURN result || jsonb_build_object('CalendarFeed', rows);
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_comeback(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
