CREATE OR REPLACE FUNCTION taleshelf_transfer_undo(row_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r public."ImportRow"; j public."DataTransfer"; c jsonb; current_entry jsonb;
  old_entry public."UserMediaEntry"; v jsonb; list_id uuid;
BEGIN
  SELECT * INTO STRICT r FROM public."ImportRow" WHERE id=row_id FOR UPDATE;
  SELECT * INTO STRICT j FROM public."DataTransfer" WHERE id=r."transferId" FOR UPDATE;
  IF j.status<>'UNDOING' OR j."expiresAt"<=now() OR r.status<>'APPLIED' THEN RETURN; END IF;
  c := r.changes;
  PERFORM pg_advisory_xact_lock(hashtextextended(j."userId"::text || r."mediaId"::text,0));
  FOR v IN SELECT value FROM jsonb_array_elements(c->'watches') LOOP
    DELETE FROM public."WatchEvent" w WHERE "userId"=j."userId" AND w.id=(v->>'id')::uuid AND to_jsonb(w)=v;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(c->'reviews') LOOP
    DELETE FROM public."Review" rev WHERE rev.id=(v->>'id')::uuid AND to_jsonb(rev)=v;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(c->'items') LOOP
    DELETE FROM public."CustomListItem" i WHERE "listId"=(v->>'listId')::uuid AND "mediaId"=r."mediaId" AND to_jsonb(i)=v;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(c->'lists') LOOP
    DELETE FROM public."CustomList" l WHERE id=(v->>'id')::uuid AND "userId"=j."userId" AND to_jsonb(l)=v
      AND NOT EXISTS (SELECT 1 FROM public."CustomListItem" WHERE "listId"=l.id);
  END LOOP;
  SELECT to_jsonb(e) INTO current_entry FROM public."UserMediaEntry" e
    WHERE "userId"=j."userId" AND "mediaId"=r."mediaId" FOR UPDATE;
  IF current_entry=c->'after' AND c->'before' IS DISTINCT FROM c->'after' THEN
    IF c->'before'='null'::jsonb THEN
      DELETE FROM public."UserMediaEntry" e WHERE "userId"=j."userId" AND "mediaId"=r."mediaId"
        AND NOT EXISTS (SELECT 1 FROM public."WatchEvent" WHERE "userId"=j."userId" AND "mediaId"=r."mediaId")
        AND NOT EXISTS (SELECT 1 FROM public."Review" WHERE "authorId"=j."userId" AND "mediaId"=r."mediaId")
        AND NOT EXISTS (SELECT 1 FROM public."CustomListItem" i JOIN public."CustomList" l ON l.id=i."listId"
          WHERE l."userId"=j."userId" AND i."mediaId"=r."mediaId");
    ELSE
      SELECT * INTO old_entry FROM jsonb_populate_record(NULL::public."UserMediaEntry",c->'before');
      UPDATE public."UserMediaEntry" SET status=old_entry.status,rating=old_entry.rating,
        favorite=old_entry.favorite,notes=old_entry.notes,"updatedAt"=now()
        WHERE "userId"=j."userId" AND "mediaId"=r."mediaId";
    END IF;
  END IF;
  UPDATE public."ImportRow" SET status='UNDONE' WHERE id=row_id;
END $$;

