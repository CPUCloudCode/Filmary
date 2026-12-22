-- Own season ratings: private, one per person, series and regular season (1–100).
CREATE TABLE "SeasonRating" (
  "userId" UUID NOT NULL,
  "mediaId" UUID NOT NULL,
  "season" SMALLINT NOT NULL,
  "rating" SMALLINT NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SeasonRating_pkey" PRIMARY KEY ("userId", "mediaId", "season"),
  CONSTRAINT "SeasonRating_season_check" CHECK ("season" BETWEEN 1 AND 999),
  CONSTRAINT "SeasonRating_rating_check" CHECK ("rating" BETWEEN 1 AND 100),
  CONSTRAINT "SeasonRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SeasonRating_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SeasonRating_mediaId_idx" ON "SeasonRating"("mediaId");

-- Private account export: season ratings with the series title.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_seasons;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; rows jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_seasons(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('title', m.title)
           ORDER BY m.title, r.season), '[]')
    INTO rows
    FROM public."SeasonRating" r JOIN public."Media" m ON m.id = r."mediaId"
    WHERE r."userId" = owner_id;
  RETURN result || jsonb_build_object('SeasonRating', rows);
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_seasons(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
