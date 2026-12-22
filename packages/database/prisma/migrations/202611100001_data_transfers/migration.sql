CREATE TABLE IF NOT EXISTS "DataTransfer" (
  id uuid PRIMARY KEY, "userId" uuid NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  kind varchar(8) NOT NULL CHECK (kind IN ('IMPORT','EXPORT')),
  status varchar(16) NOT NULL DEFAULT 'QUEUED' CHECK (status IN
    ('QUEUED','MATCHING','PREVIEW','IMPORTING','COMPLETED','FAILED','CANCELLED','UNDOING','UNDONE')),
  filename varchar(160) NOT NULL, fingerprint varchar(64) NOT NULL,
  options jsonb NOT NULL DEFAULT '{}', summary jsonb NOT NULL DEFAULT '{}',
  upload bytea, download bytea, error text,
  "expiresAt" timestamptz(3) NOT NULL, "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "DataTransfer_userId_createdAt_idx" ON "DataTransfer" ("userId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "DataTransfer_status_expiresAt_idx" ON "DataTransfer" (status, "expiresAt");
-- One active transfer per account, enforced across API processes and concurrent requests.
CREATE UNIQUE INDEX IF NOT EXISTS "DataTransfer_active_user" ON "DataTransfer" ("userId")
  WHERE status IN ('QUEUED','MATCHING','PREVIEW','IMPORTING','UNDOING');
CREATE TABLE IF NOT EXISTS "ImportRow" (
  id uuid PRIMARY KEY, "transferId" uuid NOT NULL REFERENCES "DataTransfer"(id) ON DELETE CASCADE,
  position integer NOT NULL, payload jsonb NOT NULL, status varchar(16) NOT NULL DEFAULT 'PENDING',
  "mediaId" uuid REFERENCES "Media"(id) ON DELETE RESTRICT,
  candidates jsonb NOT NULL DEFAULT '[]', message text, changes jsonb,
  UNIQUE ("transferId", position)
);
CREATE INDEX IF NOT EXISTS "ImportRow_transferId_status_idx" ON "ImportRow" ("transferId", status);

-- The metadata worker still cannot SELECT or modify personal tables directly. These
-- capabilities derive the owner from an API-created job, never from a caller-supplied user.
CREATE OR REPLACE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE owner_id uuid; result jsonb; spec text[]; rows jsonb;
BEGIN
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer"
    WHERE id=job_id AND kind='EXPORT' AND status='QUEUED' AND "expiresAt">now() FOR UPDATE;
    SELECT to_jsonb(u)-'issuer'-'subject' INTO result FROM public."User" u WHERE id=owner_id;
  result := jsonb_build_object('profile',result);
  FOREACH spec SLICE 1 IN ARRAY ARRAY[
    ['UserMediaEntry','userId'], ['EpisodeProgress','userId'], ['WatchEvent','userId'],
    ['CustomList','userId'], ['FavoriteEntity','userId'], ['UserMilestone','userId'],
    ['ListActivity','userId'], ['AuditEvent','userId'], ['Notification','userId'],
    ['Review','authorId'], ['ReviewLike','userId'], ['ReviewComment','authorId'],
    ['ReviewCommentVote','userId'], ['ReviewReport','reporterId'],
    ['Community','creatorId'], ['CommunityMember','userId'], ['CommunityPost','authorId'],
    ['CommunityComment','authorId'], ['CommunityPostVote','userId'],
    ['CommunityCommentVote','userId'], ['CommunityReport','reporterId'],
    ['CommunitySave','userId'], ['CommunityPollVote','userId'], ['UserRanking','userId']
  ] LOOP
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb) FROM public.%I t WHERE %I=$1',spec[1],spec[2]) INTO rows USING owner_id;
    result := result || jsonb_build_object(spec[1],rows);
  END LOOP;
  SELECT coalesce(jsonb_agg(to_jsonb(i)), '[]') INTO rows FROM public."CustomListItem" i
    JOIN public."CustomList" l ON l.id=i."listId" WHERE l."userId"=owner_id;
  result := result || jsonb_build_object('CustomListItem',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind',kind,'mime',mime,'version',version,
    'updatedAt',"updatedAt",'base64',encode(data,'base64'))),'[]') INTO rows
    FROM public."UserImage" WHERE "userId"=owner_id;
  result := result || jsonb_build_object('UserImage',rows);
  -- Peer handles are sufficient for portability; never export peers' private records.
  SELECT coalesce(jsonb_agg(jsonb_build_object('username',u.username,'createdAt',f."createdAt")),'[]') INTO rows
    FROM public."Follow" f JOIN public."User" u ON u.id=f."followingId" WHERE f."followerId"=owner_id;
  result := result || jsonb_build_object('following',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('username',u.username,'createdAt',f."createdAt")),'[]') INTO rows
    FROM public."Follow" f JOIN public."User" u ON u.id=f."followerId" WHERE f."followingId"=owner_id;
  result := result || jsonb_build_object('followers',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('username',u.username,'createdAt',b."createdAt")),'[]') INTO rows
    FROM public."Block" b JOIN public."User" u ON u.id=b."blockedId" WHERE b."blockerId"=owner_id;
  result := result || jsonb_build_object('blocking',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(f)),'[]') INTO rows FROM public."Friendship" f
    WHERE "requesterId"=owner_id OR "recipientId"=owner_id;
  result := result || jsonb_build_object('Friendship',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('references',
    (SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') FROM public."ExternalReference" r WHERE r."mediaId"=m.id))),'[]')
    INTO rows FROM public."Media" m WHERE m.id IN (
      SELECT "mediaId" FROM public."UserMediaEntry" WHERE "userId"=owner_id UNION
      SELECT "mediaId" FROM public."WatchEvent" WHERE "userId"=owner_id UNION
      SELECT i."mediaId" FROM public."CustomListItem" i JOIN public."CustomList" l ON l.id=i."listId" WHERE l."userId"=owner_id UNION
      SELECT "mediaId" FROM public."Review" WHERE "authorId"=owner_id UNION
      SELECT e."mediaId" FROM public."Episode" e JOIN public."EpisodeProgress" p ON e.id=p."episodeId" WHERE p."userId"=owner_id);
  result := result || jsonb_build_object('Media',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('seasonNumber',s.number)),'[]') INTO rows
    FROM public."Episode" e JOIN public."Season" s ON s.id=e."seasonId"
    WHERE e.id IN (SELECT "episodeId" FROM public."EpisodeProgress" WHERE "userId"=owner_id UNION
      SELECT "episodeId" FROM public."WatchEvent" WHERE "userId"=owner_id);
  RETURN result || jsonb_build_object('Episode',rows);
END $$;

CREATE OR REPLACE FUNCTION taleshelf_transfer_apply(row_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r public."ImportRow"; j public."DataTransfer"; p jsonb; before_entry jsonb;
  after_entry jsonb; m public."Media"; w jsonb; n text; list_id uuid; new_id uuid;
  created_watches jsonb := '[]'; created_reviews jsonb := '[]'; created_lists jsonb := '[]';
  created_items jsonb := '[]'; watch_time timestamptz; actual_key text;
BEGIN
  SELECT * INTO STRICT r FROM public."ImportRow" WHERE id=row_id FOR UPDATE;
  SELECT * INTO STRICT j FROM public."DataTransfer" WHERE id=r."transferId" FOR UPDATE;
  IF j.kind<>'IMPORT' OR j.status<>'IMPORTING' OR j."expiresAt"<=now() OR r.status<>'READY' THEN RETURN; END IF;
  -- Serializes import writes with other transfers for this account/title.
  PERFORM pg_advisory_xact_lock(hashtextextended(j."userId"::text || r."mediaId"::text,0));
  SELECT * INTO STRICT m FROM public."Media" WHERE id=r."mediaId";
  p := r.payload;
  SELECT to_jsonb(e) INTO before_entry FROM public."UserMediaEntry" e
    WHERE "userId"=j."userId" AND "mediaId"=m.id FOR UPDATE;
  INSERT INTO public."UserMediaEntry" (id,"userId","mediaId",status,rating,favorite,notes,visibility,"updatedAt")
    VALUES (gen_random_uuid(),j."userId",m.id,(p->>'status')::public."TrackingStatus",
      (p->>'rating')::integer,coalesce((p->>'favorite')::boolean,false),coalesce(p->>'notes',''),'PRIVATE',now())
    ON CONFLICT ("userId","mediaId") DO UPDATE SET
      rating=coalesce("UserMediaEntry".rating,EXCLUDED.rating),
      favorite="UserMediaEntry".favorite OR EXCLUDED.favorite,
      notes=CASE WHEN "UserMediaEntry".notes='' THEN EXCLUDED.notes ELSE "UserMediaEntry".notes END,
      status=coalesce("UserMediaEntry".status,EXCLUDED.status), "updatedAt"=now()
    WHERE ("UserMediaEntry".rating IS NULL AND EXCLUDED.rating IS NOT NULL)
      OR (NOT "UserMediaEntry".favorite AND EXCLUDED.favorite)
      OR ("UserMediaEntry".notes='' AND EXCLUDED.notes<>'') OR "UserMediaEntry".status IS NULL;
  IF m.type='MOVIE' THEN
    FOR w IN SELECT value FROM jsonb_array_elements(p->'watches') LOOP
      watch_time := coalesce(((w->>'date') || 'T12:00:00Z')::timestamptz, j."createdAt");
      -- Independent of upload/job ID: retries and repeated exports cannot duplicate a view.
      actual_key := 'import:' || m.id::text || ':' || (w->>'key');
      IF (SELECT count(*) FROM public."WatchEvent" WHERE "userId"=j."userId" AND "mediaId"=m.id
        AND (w->>'date' IS NULL OR
          (NOT backfill AND ("watchedAt" AT TIME ZONE 'UTC')::date=(w->>'date')::date)))
          < (CASE WHEN w->>'date' IS NULL THEN 1 ELSE split_part(w->>'key',':',2)::integer END) THEN
        new_id := NULL;
        INSERT INTO public."WatchEvent" (id,"userId","mediaId","watchedAt","runtimeMinutes","idempotencyKey",backfill)
          VALUES (gen_random_uuid(),j."userId",m.id,watch_time,coalesce(m."runtimeMinutes",0),actual_key,w->>'date' IS NULL)
          ON CONFLICT ("userId","idempotencyKey") DO NOTHING RETURNING id INTO new_id;
        IF new_id IS NOT NULL THEN
          SELECT created_watches || jsonb_build_array(to_jsonb(v)) INTO created_watches
            FROM public."WatchEvent" v WHERE id=new_id;
        END IF;
      END IF;
    END LOOP;
  END IF;
  -- Taleshelf has one review per title. Preserve additional source reviews as private notes.
  IF jsonb_array_length(p->'reviews')>0 THEN
    new_id := NULL;
    INSERT INTO public."Review" (id,"authorId","mediaId",title,body,visibility,published,"createdAt","updatedAt")
      VALUES (gen_random_uuid(),j."userId",m.id,left(p->>'title',120),
        p->'reviews'->0->>'body','PRIVATE',false,
        coalesce((p->'reviews'->0->>'date')::date::timestamptz,j."createdAt"),now())
      ON CONFLICT ("authorId","mediaId") DO NOTHING RETURNING id INTO new_id;
    IF new_id IS NOT NULL THEN
      SELECT jsonb_build_array(to_jsonb(v)) INTO created_reviews FROM public."Review" v WHERE id=new_id;
    ELSE
      -- Preserve a source review when an existing Taleshelf review occupies the one-review slot.
      UPDATE public."UserMediaEntry" SET notes=notes || E'\nImportierte Rezension:\n' || (p->'reviews'->0->>'body'),"updatedAt"=now()
        WHERE "userId"=j."userId" AND "mediaId"=m.id AND position((p->'reviews'->0->>'body') in notes)=0
          AND NOT EXISTS (SELECT 1 FROM public."Review" WHERE "authorId"=j."userId" AND "mediaId"=m.id AND body=p->'reviews'->0->>'body');
    END IF;
  END IF;
  FOR n IN SELECT jsonb_array_elements_text(p->'lists') LOOP
    -- Never attach imported private titles to an existing public list with the same name.
    SELECT id INTO list_id FROM public."CustomList"
      WHERE "userId"=j."userId" AND name=n AND visibility='PRIVATE' ORDER BY "createdAt" LIMIT 1;
    IF list_id IS NULL THEN
      list_id := gen_random_uuid();
      INSERT INTO public."CustomList" (id,"userId",name,visibility,"updatedAt") VALUES (list_id,j."userId",n,'PRIVATE',now());
      SELECT created_lists || jsonb_build_array(to_jsonb(l)) INTO created_lists FROM public."CustomList" l WHERE id=list_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public."CustomListItem" WHERE "listId"=list_id AND "mediaId"=m.id) THEN
      INSERT INTO public."CustomListItem" ("listId","mediaId",position)
        SELECT list_id,m.id,coalesce(max(position),-1)+1 FROM public."CustomListItem" WHERE "listId"=list_id;
      SELECT created_items || jsonb_build_array(to_jsonb(i)) INTO created_items FROM public."CustomListItem" i WHERE "listId"=list_id AND "mediaId"=m.id;
    END IF;
  END LOOP;
  SELECT to_jsonb(e) INTO after_entry FROM public."UserMediaEntry" e WHERE "userId"=j."userId" AND "mediaId"=m.id;
  UPDATE public."ImportRow" SET status='APPLIED',changes=jsonb_build_object(
    'before',before_entry,'after',after_entry,'watches',created_watches,'reviews',created_reviews,
    'lists',created_lists,'items',created_items) WHERE id=row_id;
END $$;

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
  IF current_entry=c->'after' THEN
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

REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid),taleshelf_transfer_apply(uuid),taleshelf_transfer_undo(uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='taleshelf_worker') THEN
    GRANT SELECT,DELETE ON "DataTransfer" TO taleshelf_worker;
    GRANT UPDATE (status,summary,download,upload,error,"updatedAt") ON "DataTransfer" TO taleshelf_worker;
    GRANT SELECT,INSERT,UPDATE,DELETE ON "ImportRow" TO taleshelf_worker;
    GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid),taleshelf_transfer_apply(uuid),taleshelf_transfer_undo(uuid) TO taleshelf_worker;
  END IF;
END $$;
