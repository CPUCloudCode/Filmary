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
  SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]') INTO rows FROM public."CommunityPoll" p
    JOIN public."CommunityPost" post ON post.id=p."postId" WHERE post."authorId"=owner_id;
  result := result || jsonb_build_object('CommunityPoll',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(o)),'[]') INTO rows FROM public."CommunityPollOption" o
    JOIN public."CommunityPost" post ON post.id=o."postId" WHERE post."authorId"=owner_id;
  result := result || jsonb_build_object('CommunityPollOption',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(ref)),'[]') INTO rows FROM public."CommunityReference" ref
    LEFT JOIN public."CommunityPost" post ON post.id=ref."postId"
    LEFT JOIN public."Community" channel ON channel.id=ref."communityId"
    WHERE post."authorId"=owner_id OR channel."creatorId"=owner_id;
  result := result || jsonb_build_object('CommunityReference',rows);
  SELECT coalesce(jsonb_agg(jsonb_build_object('communityId',i."communityId",'mime',i.mime,
    'version',i.version,'updatedAt',i."updatedAt",'base64',encode(i.data,'base64'))),'[]') INTO rows
    FROM public."CommunityImage" i JOIN public."Community" c ON c.id=i."communityId" WHERE c."creatorId"=owner_id;
  result := result || jsonb_build_object('CommunityImage',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(t)-'upload'-'download'),'[]') INTO rows FROM public."DataTransfer" t
    WHERE t."userId"=owner_id AND t.id<>job_id;
  result := result || jsonb_build_object('DataTransfer',rows);
  SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') INTO rows FROM public."ImportRow" r
    JOIN public."DataTransfer" t ON t.id=r."transferId" WHERE t."userId"=owner_id;
  result := result || jsonb_build_object('ImportRow',rows);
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
  desired_position integer; imported_list boolean;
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
    imported_list := false;
    -- Never attach imported private titles to an existing public list with the same name.
    SELECT id INTO list_id FROM public."CustomList"
      WHERE "userId"=j."userId" AND name=n AND visibility='PRIVATE' ORDER BY "createdAt" LIMIT 1;
    IF list_id IS NULL THEN
      list_id := gen_random_uuid();
      INSERT INTO public."CustomList" (id,"userId",name,description,visibility,"updatedAt")
        VALUES (list_id,j."userId",n,coalesce(p->'listMetadata'->n->>'description',''),'PRIVATE',now());
      imported_list := true;
      SELECT created_lists || jsonb_build_array(to_jsonb(l)) INTO created_lists FROM public."CustomList" l WHERE id=list_id;
    END IF;
    IF NOT imported_list THEN
      SELECT EXISTS (SELECT 1 FROM public."ImportRow" other,
        LATERAL jsonb_array_elements(other.changes->'lists') item
        WHERE other."transferId"=j.id AND item->>'id'=list_id::text) INTO imported_list;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public."CustomListItem" WHERE "listId"=list_id AND "mediaId"=m.id) THEN
      desired_position := CASE WHEN imported_list THEN (p->'listMetadata'->n->>'position')::integer END;
      IF desired_position IS NULL OR EXISTS (SELECT 1 FROM public."CustomListItem" WHERE "listId"=list_id AND position=desired_position) THEN
        SELECT coalesce(max(position),-1)+1 INTO desired_position FROM public."CustomListItem" WHERE "listId"=list_id;
      END IF;
      INSERT INTO public."CustomListItem" ("listId","mediaId",position)
        VALUES (list_id,m.id,desired_position);
      SELECT created_items || jsonb_build_array(to_jsonb(i)) INTO created_items FROM public."CustomListItem" i WHERE "listId"=list_id AND "mediaId"=m.id;
    END IF;
  END LOOP;
  SELECT to_jsonb(e) INTO after_entry FROM public."UserMediaEntry" e WHERE "userId"=j."userId" AND "mediaId"=m.id;
  UPDATE public."ImportRow" SET status='APPLIED',changes=jsonb_build_object(
    'before',before_entry,'after',after_entry,'watches',created_watches,'reviews',created_reviews,
    'lists',created_lists,'items',created_items) WHERE id=row_id;
END $$;

