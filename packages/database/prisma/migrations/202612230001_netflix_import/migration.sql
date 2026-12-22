-- Netflix import: before the preview the worker leaves out viewings the diary already has. The
-- worker role cannot read diaries; this returns, for one import row of a transfer that is being
-- matched, only what is logged for that title: the film's viewing days, how many viewings have
-- no date, the watched episodes ("<season>x<number>") and whether a library entry exists.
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
