-- Netflix import: the library status of the title as well, so a planned title can follow the
-- Netflix history when the person lets the import win ("Netflix gewinnt"); otherwise unchanged.
CREATE OR REPLACE FUNCTION taleshelf_transfer_logged(row_id uuid, media_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE owner uuid;
BEGIN
  SELECT j."userId" INTO owner FROM public."ImportRow" r
    JOIN public."DataTransfer" j ON j.id=r."transferId"
    WHERE r.id=row_id AND j.kind='IMPORT' AND j.status='MATCHING' AND j."expiresAt">now();
  IF owner IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'entry', EXISTS (SELECT 1 FROM public."UserMediaEntry" WHERE "userId"=owner AND "mediaId"=media_id),
    'status', (SELECT status::text FROM public."UserMediaEntry" WHERE "userId"=owner AND "mediaId"=media_id),
    'viewings', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'day', to_char(("watchedAt" AT TIME ZONE 'UTC')::date,'YYYY-MM-DD'), 'precision', "datePrecision"))
      FROM public."WatchEvent" WHERE "userId"=owner AND "mediaId"=media_id
        AND "episodeId" IS NULL AND NOT backfill), '[]'),
    'undated', (SELECT count(*) FROM public."WatchEvent" WHERE "userId"=owner AND "mediaId"=media_id
        AND "episodeId" IS NULL AND backfill),
    'episodes', coalesce((SELECT jsonb_agg(DISTINCT s.number || 'x' || e.number)
      FROM public."Episode" e JOIN public."Season" s ON s.id=e."seasonId"
      WHERE e."mediaId"=media_id AND (
        EXISTS (SELECT 1 FROM public."EpisodeProgress" p WHERE p."userId"=owner AND p."episodeId"=e.id)
        OR EXISTS (SELECT 1 FROM public."WatchEvent" w WHERE w."userId"=owner AND w."episodeId"=e.id))), '[]'));
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_logged(uuid, uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='taleshelf_worker') THEN
    GRANT EXECUTE ON FUNCTION taleshelf_transfer_logged(uuid, uuid) TO taleshelf_worker;
  END IF;
END $$;
