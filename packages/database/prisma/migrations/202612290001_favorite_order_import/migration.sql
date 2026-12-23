-- Importing a Taleshelf archive keeps the order of favourites: films, series and books keep their
-- own places ("favoritePosition"), and the settings include the blocks of the favourites overview.
-- The functions are otherwise unchanged.
CREATE OR REPLACE FUNCTION taleshelf_transfer_apply(row_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r public."ImportRow"; j public."DataTransfer"; p jsonb; before_entry jsonb;
  after_entry jsonb; m public."Media"; w jsonb; n text; list_id uuid; new_id uuid;
  created_watches jsonb := '[]'; created_reviews jsonb := '[]'; created_lists jsonb := '[]';
  created_items jsonb := '[]'; watch_time timestamptz; actual_key text;
  desired_position integer; imported_list boolean;
  target_visibility public."Visibility";
  existing_entry public."UserMediaEntry"; desired_entry public."UserMediaEntry";
  overwrite_values boolean;
  ep_id uuid; ep_runtime integer; progress_ids uuid[] := ARRAY[]::uuid[];
  created_progress jsonb := '[]'; changed_episode_ratings jsonb := '[]';
  created_season_ratings jsonb := '[]'; changed_season_ratings jsonb := '[]';
  old_rating integer; new_rating integer; season_no integer;
  total_aired integer; watched_regular integer; own_favorites integer;
BEGIN
  SELECT * INTO STRICT r FROM public."ImportRow" WHERE id=row_id FOR UPDATE;
  SELECT * INTO STRICT j FROM public."DataTransfer" WHERE id=r."transferId" FOR UPDATE;
  IF j.kind<>'IMPORT' OR j.status<>'IMPORTING' OR j."expiresAt"<=now() OR r.status<>'READY' THEN RETURN; END IF;
  -- Serializes import writes with other transfers for this account/title.
  PERFORM pg_advisory_xact_lock(hashtextextended(j."userId"::text || r."mediaId"::text,0));
  SELECT * INTO STRICT m FROM public."Media" WHERE id=r."mediaId";
  p := r.payload;
  target_visibility := coalesce(j.options->>'visibility','PRIVATE')::public."Visibility";
  overwrite_values := coalesce(j.options->>'mergePolicy','KEEP')='OVERWRITE';
  -- Insert first: a concurrent manual creation must be treated as an existing entry,
  -- including its true before-image for undo. Never create a second library entry.
  INSERT INTO public."UserMediaEntry" (id,"userId","mediaId",status,rating,favorite,notes,visibility,"updatedAt")
    VALUES (gen_random_uuid(),j."userId",m.id,(p->>'status')::public."TrackingStatus",
      (p->>'rating')::integer,coalesce((p->>'favorite')::boolean,false),coalesce(p->>'notes',''),target_visibility,now())
    ON CONFLICT ("userId","mediaId") DO NOTHING RETURNING id INTO new_id;
  IF new_id IS NULL THEN
    SELECT * INTO STRICT existing_entry FROM public."UserMediaEntry"
      WHERE "userId"=j."userId" AND "mediaId"=m.id FOR UPDATE;
    before_entry := to_jsonb(existing_entry);
    desired_entry := existing_entry;
    IF (existing_entry.rating IS NULL OR overwrite_values) AND p->>'rating' IS NOT NULL THEN
      desired_entry.rating := (p->>'rating')::integer;
    END IF;
    IF existing_entry.status IS NULL OR (overwrite_values AND coalesce(p->'providedFields' ? 'status',false)) THEN
      desired_entry.status := (p->>'status')::public."TrackingStatus";
    END IF;
    IF overwrite_values AND (coalesce(p->'providedFields' ? 'favorite',false)
      OR coalesce((p->>'favorite')::boolean,false)) THEN
      desired_entry.favorite := (p->>'favorite')::boolean;
    END IF;
    IF (existing_entry.notes='' OR overwrite_values) AND coalesce(p->>'notes','')<>'' THEN
      desired_entry.notes := p->>'notes';
    END IF;
    UPDATE public."UserMediaEntry" SET rating=desired_entry.rating, status=desired_entry.status,
      favorite=desired_entry.favorite, notes=desired_entry.notes,"updatedAt"=now()
      WHERE id=existing_entry.id AND
        (rating,status,favorite,notes) IS DISTINCT FROM
        (desired_entry.rating,desired_entry.status,desired_entry.favorite,desired_entry.notes);
    IF NOT desired_entry.favorite AND existing_entry.favorite THEN
      UPDATE public."UserMediaEntry" SET "favoritePosition"=NULL WHERE id=existing_entry.id;
    END IF;
  END IF;
  -- Own order of favourites (Taleshelf archive), like sorting in the app without touching updatedAt.
  -- Merging keeps an order that exists here: the restored favourites follow behind it.
  IF jsonb_typeof(p->'favoritePosition')='number' THEN
    SELECT coalesce(max(e."favoritePosition"),0) INTO own_favorites FROM public."UserMediaEntry" e
      JOIN public."Media" em ON em.id=e."mediaId"
      WHERE NOT overwrite_values AND e."userId"=j."userId" AND e.favorite AND em.type=m.type
        AND e."favoritePosition" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."ImportRow" other
          WHERE other."transferId"=j.id AND other."mediaId"=e."mediaId" AND other.status='APPLIED'
            AND other.changes->'before'->>'favoritePosition' IS NULL);
    UPDATE public."UserMediaEntry" SET "favoritePosition"=own_favorites+(p->>'favoritePosition')::integer
      WHERE "userId"=j."userId" AND "mediaId"=m.id AND favorite
        AND ("favoritePosition" IS NULL OR overwrite_values);
  END IF;
  IF m.type='MOVIE' THEN
    FOR w IN SELECT value FROM jsonb_array_elements(coalesce(p->'watches','[]')) LOOP
      watch_time := coalesce((w->>'at')::timestamptz, ((w->>'date') || 'T12:00:00Z')::timestamptz, j."createdAt");
      -- Independent of upload/job ID: retries and repeated exports cannot duplicate a view.
      actual_key := 'import:' || m.id::text || ':' || (w->>'key');
      IF (SELECT count(*) FROM public."WatchEvent" WHERE "userId"=j."userId" AND "mediaId"=m.id
        AND "episodeId" IS NULL AND (w->>'date' IS NULL OR
          (NOT backfill AND ("watchedAt" AT TIME ZONE 'UTC')::date=(w->>'date')::date)))
          < (CASE WHEN w->>'date' IS NULL THEN 1 ELSE split_part(w->>'key',':',2)::integer END) THEN
        new_id := NULL;
        INSERT INTO public."WatchEvent" (id,"userId","mediaId","watchedAt","runtimeMinutes","idempotencyKey",backfill,"datePrecision")
          VALUES (gen_random_uuid(),j."userId",m.id,watch_time,coalesce(m."runtimeMinutes",0),actual_key,w->>'date' IS NULL,
            CASE WHEN w->>'date' IS NOT NULL AND w->>'precision' IN ('MONTH','YEAR') THEN w->>'precision' ELSE 'DAY' END)
          ON CONFLICT ("userId","idempotencyKey") DO NOTHING RETURNING id INTO new_id;
        IF new_id IS NOT NULL THEN
          SELECT created_watches || jsonb_build_array(to_jsonb(v)) INTO created_watches
            FROM public."WatchEvent" v WHERE id=new_id;
        END IF;
      END IF;
    END LOOP;
  ELSE
    -- Episode history: episodes are matched by season and episode number (TMDB numbering).
    FOR w IN SELECT value FROM jsonb_array_elements(coalesce(p->'episodes','[]')) LOOP
      SELECT e.id, e."runtimeMinutes" INTO ep_id, ep_runtime FROM public."Episode" e
        JOIN public."Season" s ON s.id=e."seasonId"
        WHERE e."mediaId"=m.id AND s.number=(w->>'season')::integer AND e.number=(w->>'number')::integer;
      CONTINUE WHEN ep_id IS NULL;
      watch_time := coalesce((w->>'at')::timestamptz, ((w->>'date') || 'T12:00:00Z')::timestamptz, j."createdAt");
      actual_key := left('import:' || m.id::text || ':' || (w->>'key'), 160);
      IF (SELECT count(*) FROM public."WatchEvent" WHERE "userId"=j."userId" AND "episodeId"=ep_id
        AND (w->>'date' IS NULL OR
          (NOT backfill AND ("watchedAt" AT TIME ZONE 'UTC')::date=(w->>'date')::date)))
          < (CASE WHEN w->>'date' IS NULL THEN 1 ELSE split_part(w->>'key',':',3)::integer END) THEN
        new_id := NULL;
        INSERT INTO public."WatchEvent" (id,"userId","mediaId","episodeId","watchedAt","runtimeMinutes","idempotencyKey",backfill,"datePrecision")
          VALUES (gen_random_uuid(),j."userId",m.id,ep_id,watch_time,coalesce(ep_runtime,m."runtimeMinutes",0),actual_key,w->>'date' IS NULL,
            CASE WHEN w->>'date' IS NOT NULL AND w->>'precision' IN ('MONTH','YEAR') THEN w->>'precision' ELSE 'DAY' END)
          ON CONFLICT ("userId","idempotencyKey") DO NOTHING RETURNING id INTO new_id;
        IF new_id IS NOT NULL THEN
          SELECT created_watches || jsonb_build_array(to_jsonb(v)) INTO created_watches
            FROM public."WatchEvent" v WHERE id=new_id;
          -- Progress only follows viewings created here; existing progress (e.g. a reset
          -- rewatch) stays the person's own decision.
          INSERT INTO public."EpisodeProgress" ("userId","episodeId","completedAt")
            VALUES (j."userId",ep_id,watch_time) ON CONFLICT DO NOTHING RETURNING "episodeId" INTO new_id;
          IF new_id IS NOT NULL THEN progress_ids := array_append(progress_ids, new_id); END IF;
        END IF;
      END IF;
    END LOOP;
    FOR w IN SELECT value FROM jsonb_array_elements(coalesce(p->'episodeRatings','[]')) LOOP
      new_rating := (w->>'rating')::integer;
      CONTINUE WHEN new_rating IS NULL OR new_rating NOT BETWEEN 1 AND 100;
      SELECT e.id INTO ep_id FROM public."Episode" e JOIN public."Season" s ON s.id=e."seasonId"
        WHERE e."mediaId"=m.id AND s.number=(w->>'season')::integer AND e.number=(w->>'number')::integer;
      CONTINUE WHEN ep_id IS NULL;
      -- Episode ratings need a watched episode, as in the app.
      SELECT rating INTO old_rating FROM public."EpisodeProgress"
        WHERE "userId"=j."userId" AND "episodeId"=ep_id FOR UPDATE;
      CONTINUE WHEN NOT FOUND;
      CONTINUE WHEN old_rating IS NOT NULL AND (NOT overwrite_values OR old_rating=new_rating);
      UPDATE public."EpisodeProgress" SET rating=new_rating WHERE "userId"=j."userId" AND "episodeId"=ep_id;
      IF NOT ep_id = ANY(progress_ids) THEN
        changed_episode_ratings := changed_episode_ratings || jsonb_build_array(jsonb_build_object(
          'episodeId',ep_id,'before',old_rating,'after',new_rating));
      END IF;
    END LOOP;
    SELECT coalesce(jsonb_agg(to_jsonb(pr)),'[]') INTO created_progress FROM public."EpisodeProgress" pr
      WHERE pr."userId"=j."userId" AND pr."episodeId"=ANY(progress_ids);
    FOR w IN SELECT value FROM jsonb_array_elements(coalesce(p->'seasonRatings','[]')) LOOP
      season_no := (w->>'season')::integer; new_rating := (w->>'rating')::integer;
      CONTINUE WHEN season_no IS NULL OR season_no < 1 OR new_rating IS NULL OR new_rating NOT BETWEEN 1 AND 100;
      -- Same rule as the app: a season rating needs at least one watched episode.
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public."EpisodeProgress" pr
        JOIN public."Episode" e ON e.id=pr."episodeId" JOIN public."Season" s ON s.id=e."seasonId"
        WHERE pr."userId"=j."userId" AND e."mediaId"=m.id AND s.number=season_no);
      SELECT rating INTO old_rating FROM public."SeasonRating"
        WHERE "userId"=j."userId" AND "mediaId"=m.id AND season=season_no FOR UPDATE;
      IF NOT FOUND THEN
        INSERT INTO public."SeasonRating" ("userId","mediaId",season,rating,"updatedAt")
          VALUES (j."userId",m.id,season_no,new_rating,now());
        SELECT created_season_ratings || jsonb_build_array(to_jsonb(sr)) INTO created_season_ratings
          FROM public."SeasonRating" sr WHERE "userId"=j."userId" AND "mediaId"=m.id AND season=season_no;
      ELSIF overwrite_values AND old_rating<>new_rating THEN
        UPDATE public."SeasonRating" SET rating=new_rating,"updatedAt"=now()
          WHERE "userId"=j."userId" AND "mediaId"=m.id AND season=season_no;
        changed_season_ratings := changed_season_ratings || jsonb_build_array(jsonb_build_object(
          'season',season_no,'before',old_rating,'after',new_rating));
      END IF;
    END LOOP;
  END IF;
  -- "Planned" means not seen yet: imported viewings turn a planned entry into a watched one.
  IF jsonb_array_length(created_watches)>0 THEN
    UPDATE public."UserMediaEntry" SET status=CASE WHEN m.type='MOVIE' THEN 'COMPLETED'
        ELSE 'WATCHING' END::public."TrackingStatus","updatedAt"=now()
      WHERE "userId"=j."userId" AND "mediaId"=m.id AND (status IS NULL OR status='PLANNING');
  END IF;
  -- Same automation as tracking: a show with every aired regular episode watched is completed,
  -- also a running one (caught up); taleshelf_reopen_caught_up_series reopens it for new episodes.
  IF m.type='TV' AND cardinality(progress_ids)>0 THEN
    SELECT coalesce(sum(CASE WHEN s."episodesImportedAt" IS NOT NULL THEN
        (SELECT count(*) FROM public."Episode" e WHERE e."seasonId"=s.id AND e."airDate"<=current_date)
        ELSE coalesce(s."episodeCount",0) END),0)
      INTO total_aired FROM public."Season" s WHERE s."mediaId"=m.id AND s.number>0;
    SELECT count(*) INTO watched_regular FROM public."EpisodeProgress" pr
      JOIN public."Episode" e ON e.id=pr."episodeId" JOIN public."Season" s ON s.id=e."seasonId"
      WHERE pr."userId"=j."userId" AND e."mediaId"=m.id AND s.number>0;
    IF total_aired>0 AND watched_regular>=total_aired THEN
      UPDATE public."UserMediaEntry" SET status='COMPLETED',"updatedAt"=now(),
          "completedAt"=coalesce("completedAt",(SELECT max(pr."completedAt") FROM public."EpisodeProgress" pr
            JOIN public."Episode" e ON e.id=pr."episodeId" WHERE pr."userId"=j."userId" AND e."mediaId"=m.id)::date)
        WHERE "userId"=j."userId" AND "mediaId"=m.id AND status='WATCHING';
    END IF;
  END IF;
  -- Taleshelf has one review per title. Preserve additional source reviews as private notes.
  IF jsonb_array_length(coalesce(p->'reviews','[]'))>0 THEN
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
  FOR n IN SELECT jsonb_array_elements_text(coalesce(p->'lists','[]')) LOOP
    imported_list := false;
    -- Reuse only a list with the chosen visibility; never change an existing list's scope.
    SELECT id INTO list_id FROM public."CustomList"
      WHERE "userId"=j."userId" AND name=n AND visibility=target_visibility ORDER BY "createdAt" LIMIT 1;
    IF list_id IS NULL THEN
      list_id := gen_random_uuid();
      INSERT INTO public."CustomList" (id,"userId",name,description,visibility,"updatedAt")
        VALUES (list_id,j."userId",n,coalesce(p->'listMetadata'->n->>'description',''),target_visibility,now());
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
  -- Appending an already imported review can make the final values identical again.
  -- A repeated import must not count as a later edit solely because updatedAt changed.
  IF before_entry IS NOT NULL THEN
    UPDATE public."UserMediaEntry" e SET "updatedAt"=(before_entry->>'updatedAt')::timestamptz
      WHERE e.id=existing_entry.id AND to_jsonb(e)-'updatedAt'=before_entry-'updatedAt';
  END IF;
  SELECT to_jsonb(e) INTO after_entry FROM public."UserMediaEntry" e WHERE "userId"=j."userId" AND "mediaId"=m.id;
  UPDATE public."ImportRow" SET status='APPLIED',changes=jsonb_build_object(
    'before',before_entry,'after',after_entry,'watches',created_watches,'reviews',created_reviews,
    'lists',created_lists,'items',created_items,'progress',created_progress,
    'episodeRatings',changed_episode_ratings,'seasonRatings',created_season_ratings,
    'seasonRatingChanges',changed_season_ratings) WHERE id=row_id;
END $$;

CREATE OR REPLACE FUNCTION taleshelf_transfer_undo(row_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r public."ImportRow"; j public."DataTransfer"; c jsonb; current_entry jsonb;
  old_entry public."UserMediaEntry"; v jsonb;
BEGIN
  SELECT * INTO STRICT r FROM public."ImportRow" WHERE id=row_id FOR UPDATE;
  SELECT * INTO STRICT j FROM public."DataTransfer" WHERE id=r."transferId" FOR UPDATE;
  IF j.status<>'UNDOING' OR j."expiresAt"<=now() OR r.status<>'APPLIED' THEN RETURN; END IF;
  c := r.changes;
  PERFORM pg_advisory_xact_lock(hashtextextended(j."userId"::text || r."mediaId"::text,0));
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'watches','[]')) LOOP
    DELETE FROM public."WatchEvent" w WHERE "userId"=j."userId" AND w.id=(v->>'id')::uuid AND to_jsonb(w)=v;
  END LOOP;
  -- Only unchanged rows are removed or restored: later edits by the person win.
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'progress','[]')) LOOP
    DELETE FROM public."EpisodeProgress" pr WHERE "userId"=j."userId"
      AND "episodeId"=(v->>'episodeId')::uuid AND to_jsonb(pr)=v;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'episodeRatings','[]')) LOOP
    UPDATE public."EpisodeProgress" SET rating=(v->>'before')::integer
      WHERE "userId"=j."userId" AND "episodeId"=(v->>'episodeId')::uuid AND rating=(v->>'after')::integer;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'seasonRatings','[]')) LOOP
    DELETE FROM public."SeasonRating" sr WHERE "userId"=j."userId" AND "mediaId"=r."mediaId"
      AND season=(v->>'season')::integer AND sr.rating=(v->>'rating')::integer;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'seasonRatingChanges','[]')) LOOP
    UPDATE public."SeasonRating" SET rating=(v->>'before')::integer,"updatedAt"=now()
      WHERE "userId"=j."userId" AND "mediaId"=r."mediaId" AND season=(v->>'season')::integer
        AND rating=(v->>'after')::integer;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'reviews','[]')) LOOP
    DELETE FROM public."Review" rev WHERE rev.id=(v->>'id')::uuid AND to_jsonb(rev)=v;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'items','[]')) LOOP
    DELETE FROM public."CustomListItem" i WHERE "listId"=(v->>'listId')::uuid AND "mediaId"=r."mediaId" AND to_jsonb(i)=v;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(c->'lists','[]')) LOOP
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
        -- Restore the complete previous version so stacked imports can be undone
        -- in reverse order. The full after-image guard above protects later edits.
        favorite=old_entry.favorite,"favoritePosition"=old_entry."favoritePosition",notes=old_entry.notes,"updatedAt"=old_entry."updatedAt"
        WHERE "userId"=j."userId" AND "mediaId"=r."mediaId";
    END IF;
  END IF;
  UPDATE public."ImportRow" SET status='UNDONE' WHERE id=row_id;
END $$;

CREATE OR REPLACE FUNCTION taleshelf_transfer_apply_extra(extra_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE x public."ImportExtra"; j public."DataTransfer"; p jsonb; owner_id uuid;
  vis public."Visibility"; result_status text := 'APPLIED'; note text; change_set jsonb;
  before_row jsonb; after_row jsonb; target public."User"; wid uuid; eid uuid; new_id uuid;
  media_id uuid; item jsonb; missing integer := 0; stamp timestamptz; deleted jsonb;
  own_favorites integer; restored_position integer;
  settings_fields text[] := ARRAY['quickAdd','blindRatings','criteriaAutoScore','criteriaSettings','episodeShield','strictSpoilers',
    'statsLayout','notificationSettings','timezone','digestHour','locale','accent','scoreFormat',
    'streamingRegion','streamingVisibility','bio','favoritesLayout'];
  plan_fields text[] := ARRAY['priority','snoozedUntil','plannedAt','bingeWait','tags','withNames','criteria'];
BEGIN
  SELECT * INTO STRICT x FROM public."ImportExtra" WHERE id=extra_id FOR UPDATE;
  SELECT * INTO STRICT j FROM public."DataTransfer" WHERE id=x."transferId" FOR UPDATE;
  IF j.kind<>'IMPORT' OR j.status<>'IMPORTING' OR j."expiresAt"<=now() OR x.status<>'PENDING' THEN RETURN; END IF;
  owner_id := j."userId"; p := x.payload;
  vis := coalesce(j.options->>'visibility','PRIVATE')::public."Visibility";
  BEGIN
    CASE x.kind
    WHEN 'SETTINGS' THEN
      SELECT to_jsonb(u) INTO before_row FROM public."User" u WHERE id=owner_id FOR UPDATE;
      -- Profile visibility and section privacy stay as currently set: restores never publish.
      UPDATE public."User" SET
        "quickAdd"=CASE WHEN jsonb_typeof(p->'quickAdd')='boolean' THEN (p->>'quickAdd')::boolean ELSE "quickAdd" END,
        "blindRatings"=CASE WHEN jsonb_typeof(p->'blindRatings')='boolean' THEN (p->>'blindRatings')::boolean ELSE "blindRatings" END,
        "criteriaAutoScore"=CASE WHEN jsonb_typeof(p->'criteriaAutoScore')='boolean' THEN (p->>'criteriaAutoScore')::boolean ELSE "criteriaAutoScore" END,
        "criteriaSettings"=CASE WHEN "criteriaSettings"='{}' AND jsonb_typeof(p->'criteriaSettings')='object' AND pg_column_size(p->'criteriaSettings')<=8192
          THEN p->'criteriaSettings' ELSE "criteriaSettings" END,
        "episodeShield"=CASE WHEN jsonb_typeof(p->'episodeShield')='boolean' THEN (p->>'episodeShield')::boolean ELSE "episodeShield" END,
        "strictSpoilers"=CASE WHEN jsonb_typeof(p->'strictSpoilers')='boolean' THEN (p->>'strictSpoilers')::boolean ELSE "strictSpoilers" END,
        "statsLayout"=CASE WHEN jsonb_typeof(p->'statsLayout')='object' THEN p->'statsLayout' ELSE "statsLayout" END,
        "notificationSettings"=CASE WHEN jsonb_typeof(p->'notificationSettings')='object'
          THEN "notificationSettings" || (SELECT coalesce(jsonb_object_agg(k, v), '{}') FROM jsonb_each(p->'notificationSettings') s(k, v)
            WHERE "notificationSettings" ? k AND jsonb_typeof(v)='object')
          ELSE "notificationSettings" END,
        timezone=CASE WHEN EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=p->>'timezone') THEN p->>'timezone' ELSE timezone END,
        "digestHour"=CASE WHEN coalesce(p->>'digestHour','') ~ '^([0-9]|1[0-9]|2[0-3])$' THEN (p->>'digestHour')::smallint ELSE "digestHour" END,
        locale=CASE WHEN p->>'locale' IN ('de','en','fr','es','it') THEN p->>'locale' ELSE locale END,
        accent=CASE WHEN p->>'accent' IN ('violet','blue','cyan','green','amber','orange','red','pink')
          OR coalesce(p->>'accent','') ~ '^#[0-9a-fA-F]{6}$' THEN lower(p->>'accent') ELSE accent END,
        "scoreFormat"=CASE WHEN p->>'scoreFormat' IN (SELECT unnest(enum_range(NULL::public."ScoreFormat"))::text)
          THEN (p->>'scoreFormat')::public."ScoreFormat" ELSE "scoreFormat" END,
        "streamingRegion"=CASE WHEN coalesce(p->>'streamingRegion','') ~ '^[A-Z]{2}$' THEN p->>'streamingRegion' ELSE "streamingRegion" END,
        "streamingVisibility"=CASE WHEN p->>'streamingVisibility' IN ('PRIVATE','FOLLOWERS')
          THEN (p->>'streamingVisibility')::public."Visibility" ELSE "streamingVisibility" END,
        "favoritesLayout"=CASE WHEN jsonb_typeof(p->'favoritesLayout')='object' AND pg_column_size(p->'favoritesLayout')<=4096
          THEN p->'favoritesLayout' ELSE "favoritesLayout" END,
        bio=CASE WHEN bio='' AND length(coalesce(p->>'bio',''))<=5000 THEN coalesce(p->>'bio','') ELSE bio END
        WHERE id=owner_id;
      SELECT to_jsonb(u) INTO after_row FROM public."User" u WHERE id=owner_id;
      SELECT jsonb_object_agg(f, before_row->f) INTO before_row FROM unnest(settings_fields) f;
      SELECT jsonb_object_agg(f, after_row->f) INTO after_row FROM unnest(settings_fields) f;
      IF before_row = after_row THEN result_status := 'SKIPPED'; note := 'Einstellungen entsprechen bereits dem Archiv.';
      ELSE change_set := jsonb_build_object('before', before_row, 'after', after_row); END IF;

    WHEN 'BOOK' THEN
      wid := taleshelf_archive_book_work(p);
      IF wid IS NULL THEN
        result_status := 'SKIPPED'; note := 'Buch ist im Katalog dieser Taleshelf-Instanz nicht vorhanden.';
      ELSE
        IF coalesce(p->>'editionId','') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
          SELECT id INTO eid FROM public."BookEdition" WHERE id=(p->>'editionId')::uuid AND "workId"=wid;
        END IF;
        IF eid IS NULL AND jsonb_typeof(p->'editionIsbns')='array' THEN
          SELECT e.id INTO eid FROM public."BookIsbn" i JOIN public."BookEdition" e ON e.id=i."editionId"
            WHERE e."workId"=wid AND i.isbn IN (SELECT jsonb_array_elements_text(p->'editionIsbns')) LIMIT 1;
        END IF;
        -- Restored favourites keep their order, behind favourites already sorted here.
        IF jsonb_typeof(p->'favoritePosition')='number' AND coalesce((p->>'favorite')::boolean,false) THEN
          SELECT coalesce(max(b."favoritePosition"),0) INTO own_favorites FROM public."BookEntry" b
            WHERE b."userId"=owner_id AND b.favorite AND b."favoritePosition" IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM public."ImportExtra" other WHERE other."transferId"=j.id
                AND other.kind='BOOK' AND other.status='APPLIED'
                AND b."workId"::text IN (other.changes->>'workId', other.changes->>'orderedWorkId'));
          restored_position := own_favorites + (p->>'favoritePosition')::integer;
        END IF;
        INSERT INTO public."BookEntry" ("userId","workId","editionId",status,rating,"pagesRead","totalPages",
            "rereadCount",favorite,"favoritePosition",notes,criteria,visibility,"startedAt","completedAt","updatedAt")
          VALUES (owner_id, wid, eid, coalesce(p->>'status','PLANNING'), (p->>'rating')::integer,
            coalesce((p->>'pagesRead')::integer,0), (p->>'totalPages')::integer, coalesce((p->>'rereadCount')::integer,0),
            coalesce((p->>'favorite')::boolean,false), restored_position, left(coalesce(p->>'notes',''),10000),
            CASE WHEN jsonb_typeof(p->'criteria')='object' THEN p->'criteria' ELSE '{}' END, vis,
            (p->>'startedAt')::date, (p->>'completedAt')::date, now())
          ON CONFLICT ("userId","workId") DO NOTHING RETURNING "updatedAt" INTO stamp;
        IF stamp IS NOT NULL THEN change_set := jsonb_build_object('workId', wid);
        ELSE
          -- Already here: only a favourite that was never sorted takes its place from the archive.
          new_id := NULL;
          UPDATE public."BookEntry" SET "favoritePosition"=restored_position
            WHERE "userId"=owner_id AND "workId"=wid AND favorite AND "favoritePosition" IS NULL
              AND restored_position IS NOT NULL RETURNING "workId" INTO new_id;
          IF new_id IS NULL THEN result_status := 'SKIPPED'; note := 'Buch steht bereits in deiner Bibliothek.';
          ELSE change_set := jsonb_build_object('orderedWorkId', wid, 'favoritePosition', restored_position); END IF;
        END IF;
      END IF;

    WHEN 'BOOK_LIST' THEN
      IF EXISTS (SELECT 1 FROM public."BookList" WHERE "ownerId"=owner_id AND lower(name)=lower(p->>'name')) THEN
        result_status := 'SKIPPED'; note := 'Eine Leseliste mit diesem Namen gibt es bereits.';
      ELSE
        INSERT INTO public."BookList" (id,"ownerId",name,description,visibility,ranked,"updatedAt")
          VALUES (gen_random_uuid(), owner_id, left(p->>'name',120), left(coalesce(p->>'description',''),2000),
            vis, coalesce((p->>'ranked')::boolean,false), now()) RETURNING id INTO new_id;
        FOR item IN SELECT value FROM jsonb_array_elements(coalesce(p->'items','[]')) LOOP
          wid := taleshelf_archive_book_work(item);
          IF wid IS NULL THEN missing := missing + 1; CONTINUE; END IF;
          INSERT INTO public."BookListItem" ("listId","workId",position,note)
            VALUES (new_id, wid, coalesce((item->>'position')::integer,0), left(coalesce(item->>'note',''),2000))
            ON CONFLICT DO NOTHING;
        END LOOP;
        SELECT "updatedAt" INTO stamp FROM public."BookList" WHERE id=new_id;
        change_set := jsonb_build_object('listId', new_id, 'updatedAt', stamp);
        IF missing > 0 THEN note := missing || ' Bücher sind im Katalog nicht vorhanden und fehlen auf der Liste.'; END IF;
      END IF;

    WHEN 'BOOK_GOAL' THEN
      IF EXISTS (SELECT 1 FROM public."BookGoal" WHERE "userId"=owner_id AND metric=p->>'metric'
          AND "startDate"=(p->>'startDate')::date AND "endDate"=(p->>'endDate')::date) THEN
        result_status := 'SKIPPED'; note := 'Ein gleiches Leseziel gibt es bereits.';
      ELSE
        INSERT INTO public."BookGoal" (id,"userId",metric,target,title,"startDate","endDate",visibility,"updatedAt")
          VALUES (gen_random_uuid(), owner_id, p->>'metric', (p->>'target')::integer, left(coalesce(p->>'title',''),120),
            (p->>'startDate')::date, (p->>'endDate')::date, vis, now()) RETURNING id, "updatedAt" INTO new_id, stamp;
        change_set := jsonb_build_object('goalId', new_id, 'updatedAt', stamp);
      END IF;

    WHEN 'FOLLOW', 'BLOCK' THEN
      SELECT * INTO target FROM public."User" WHERE username=p->>'username';
      IF target.id IS NULL OR target.id=owner_id THEN
        result_status := 'SKIPPED'; note := 'Profil gibt es nicht mehr.';
      ELSIF x.kind='FOLLOW' AND (target.visibility='PRIVATE' OR EXISTS (SELECT 1 FROM public."Block"
          WHERE ("blockerId"=owner_id AND "blockedId"=target.id) OR ("blockerId"=target.id AND "blockedId"=owner_id))) THEN
        result_status := 'SKIPPED'; note := 'Profil ist nicht verfügbar.';
      ELSIF x.kind='FOLLOW' THEN
        -- Restored silently: no "new follower" notification for a reconnection.
        INSERT INTO public."Follow" ("followerId","followingId") VALUES (owner_id, target.id)
          ON CONFLICT DO NOTHING RETURNING "createdAt" INTO stamp;
        IF stamp IS NULL THEN result_status := 'SKIPPED'; note := 'Du folgst diesem Profil bereits.';
        ELSE change_set := jsonb_build_object('userId', target.id); END IF;
      ELSE
        INSERT INTO public."Block" ("blockerId","blockedId") VALUES (owner_id, target.id)
          ON CONFLICT DO NOTHING RETURNING "createdAt" INTO stamp;
        IF stamp IS NULL THEN result_status := 'SKIPPED'; note := 'Profil ist bereits blockiert.';
        ELSE
          -- Same effect as blocking in the app; the removed connections come back on undo.
          WITH gone AS (DELETE FROM public."Follow" g WHERE (g."followerId"=owner_id AND g."followingId"=target.id)
            OR (g."followerId"=target.id AND g."followingId"=owner_id) RETURNING to_jsonb(g) AS image)
          SELECT coalesce(jsonb_agg(image), '[]') INTO deleted FROM gone;
          change_set := jsonb_build_object('userId', target.id, 'follows', deleted);
          WITH gone AS (DELETE FROM public."Friendship" g WHERE owner_id IN (g."requesterId",g."recipientId")
            AND target.id IN (g."requesterId",g."recipientId") RETURNING to_jsonb(g) AS image)
          SELECT coalesce(jsonb_agg(image), '[]') INTO deleted FROM gone;
          change_set := change_set || jsonb_build_object('friendships', deleted);
          DELETE FROM public."Notification" WHERE ("userId"=owner_id AND "actorId"=target.id)
            OR ("userId"=target.id AND "actorId"=owner_id);
        END IF;
      END IF;

    WHEN 'FAVORITE' THEN
      IF p->>'kind'='CHARACTER' AND NOT EXISTS (SELECT 1 FROM public."Media"
          WHERE id::text=split_part(p->>'externalId','_',1)) THEN
        result_status := 'SKIPPED'; note := 'Titel der Rolle ist in diesem Katalog nicht vorhanden.';
      ELSIF p->>'kind'='AUTHOR' AND NOT EXISTS (SELECT 1 FROM public."BookAuthor" WHERE id::text=p->>'externalId') THEN
        result_status := 'SKIPPED'; note := 'Autor:in ist in diesem Katalog nicht vorhanden.';
      ELSE
        INSERT INTO public."FavoriteEntity" (id,"userId",kind,"externalId",name,"imagePath",subtitle,position)
          VALUES (gen_random_uuid(), owner_id, (p->>'kind')::public."FavoriteKind", p->>'externalId', p->>'name',
            p->>'imagePath', coalesce(p->>'subtitle',''), (p->>'position')::integer)
          ON CONFLICT ("userId",kind,"externalId") DO NOTHING RETURNING id INTO new_id;
        IF new_id IS NULL THEN result_status := 'SKIPPED'; note := 'Bereits unter deinen Favoriten.';
        ELSE change_set := jsonb_build_object('favoriteId', new_id); END IF;
      END IF;

    WHEN 'PERSON_RATING' THEN
      INSERT INTO public."PersonRating" (id,"userId","personId",rating,criteria,body,visibility,"updatedAt")
        VALUES (gen_random_uuid(), owner_id, (p->>'personId')::integer, (p->>'rating')::smallint,
          CASE WHEN jsonb_typeof(p->'criteria')='object' THEN p->'criteria' ELSE '{}' END,
          left(coalesce(p->>'body',''),2000), vis, now())
        ON CONFLICT ("userId","personId") DO NOTHING RETURNING id, "updatedAt" INTO new_id, stamp;
      IF new_id IS NULL THEN result_status := 'SKIPPED'; note := 'Diese Person hast du bereits bewertet.';
      ELSE change_set := jsonb_build_object('ratingId', new_id, 'updatedAt', stamp); END IF;

    WHEN 'PLAN', 'BOOKMARK', 'MUTE_SEED' THEN
      SELECT "mediaId" INTO media_id FROM public."ImportRow" WHERE "transferId"=j.id AND status='APPLIED'
        AND payload->>'sourceKey'=p->>'sourceKey' LIMIT 1;
      IF media_id IS NULL THEN
        result_status := 'SKIPPED'; note := 'Der zugehörige Titel wurde nicht wiederhergestellt.';
      ELSIF x.kind='PLAN' THEN
        SELECT to_jsonb(e) INTO before_row FROM public."UserMediaEntry" e
          WHERE "userId"=owner_id AND "mediaId"=media_id FOR UPDATE;
        UPDATE public."UserMediaEntry" e SET
          priority=CASE WHEN priority=0 AND coalesce(p->>'priority','') ~ '^[1-3]$' THEN (p->>'priority')::smallint ELSE priority END,
          "snoozedUntil"=CASE WHEN "snoozedUntil" IS NULL AND (p->>'snoozedUntil')::date > current_date
            AND (p->>'snoozedUntil')::date <= current_date + 730
            AND status IN ('PLANNING','WATCHING','REWATCHING','ON_HOLD') THEN (p->>'snoozedUntil')::date ELSE "snoozedUntil" END,
          "plannedAt"=coalesce("plannedAt", (p->>'plannedAt')::timestamptz),
          "bingeWait"="bingeWait" OR coalesce((p->>'bingeWait')::boolean,false),
          tags=CASE WHEN cardinality(tags)=0 AND jsonb_typeof(p->'tags')='array' THEN
            ARRAY(SELECT DISTINCT left(t,32) FROM jsonb_array_elements_text(p->'tags') t WHERE btrim(t)<>'' LIMIT 10)
            ELSE tags END,
          "withNames"=CASE WHEN cardinality("withNames")=0 AND jsonb_typeof(p->'withNames')='array' THEN
            ARRAY(SELECT DISTINCT left(t,40) FROM jsonb_array_elements_text(p->'withNames') t WHERE btrim(t)<>'' LIMIT 20)
            ELSE "withNames" END,
          criteria=CASE WHEN criteria='{}'::jsonb AND jsonb_typeof(p->'criteria')='object' THEN p->'criteria' ELSE criteria END
          WHERE "userId"=owner_id AND "mediaId"=media_id;
        SELECT to_jsonb(e) INTO after_row FROM public."UserMediaEntry" e WHERE "userId"=owner_id AND "mediaId"=media_id;
        SELECT jsonb_object_agg(f, before_row->f) INTO before_row FROM unnest(plan_fields) f;
        SELECT jsonb_object_agg(f, after_row->f) INTO after_row FROM unnest(plan_fields) f;
        IF before_row IS NULL OR before_row = after_row THEN result_status := 'SKIPPED'; note := 'Nichts zu ergänzen.';
        ELSE change_set := jsonb_build_object('mediaId', media_id, 'before', before_row, 'after', after_row); END IF;
      ELSIF x.kind='BOOKMARK' THEN
        INSERT INTO public."SeriesBookmark" ("userId","mediaId","seasonNumber","episodeNumber",recap,curious,reason,"updatedAt")
          VALUES (owner_id, media_id, (p->>'seasonNumber')::integer, (p->>'episodeNumber')::integer,
            left(coalesce(p->>'recap',''),1000), left(coalesce(p->>'curious',''),1000), left(coalesce(p->>'reason',''),1000), now())
          ON CONFLICT DO NOTHING RETURNING "updatedAt" INTO stamp;
        IF stamp IS NULL THEN result_status := 'SKIPPED'; note := 'Für diese Serie gibt es schon eine Notiz.';
        ELSE change_set := jsonb_build_object('mediaId', media_id, 'updatedAt', stamp); END IF;
      ELSE
        IF (SELECT count(*) FROM public."ForYouMute" WHERE "userId"=owner_id) >= 200 THEN
          result_status := 'SKIPPED'; note := 'Höchstens 200 ausgeblendete Vorschlagsquellen.';
        ELSE
          INSERT INTO public."ForYouMute" ("userId",kind,key) VALUES (owner_id, 'SEED', media_id::text)
            ON CONFLICT DO NOTHING RETURNING "createdAt" INTO stamp;
          IF stamp IS NULL THEN result_status := 'SKIPPED'; note := 'Bereits ausgeblendet.';
          ELSE change_set := jsonb_build_object('kind', 'SEED', 'key', media_id::text); END IF;
        END IF;
      END IF;

    WHEN 'MUTE_GENRE' THEN
      IF (SELECT count(*) FROM public."ForYouMute" WHERE "userId"=owner_id) >= 200 THEN
        result_status := 'SKIPPED'; note := 'Höchstens 200 ausgeblendete Vorschlagsquellen.';
      ELSE
        INSERT INTO public."ForYouMute" ("userId",kind,key) VALUES (owner_id, 'GENRE', left(p->>'key',40))
          ON CONFLICT DO NOTHING RETURNING "createdAt" INTO stamp;
        IF stamp IS NULL THEN result_status := 'SKIPPED'; note := 'Bereits ausgeblendet.';
        ELSE change_set := jsonb_build_object('kind', 'GENRE', 'key', left(p->>'key',40)); END IF;
      END IF;

    WHEN 'SUBSCRIPTION' THEN
      INSERT INTO public."StreamingSubscription" ("userId","providerId",name,"logoPath","endsOn","priceCents",currency)
        VALUES (owner_id, (p->>'providerId')::integer, left(p->>'name',120), left(p->>'logoPath',200),
          (p->>'endsOn')::date, (p->>'priceCents')::integer, upper(p->>'currency'))
        ON CONFLICT DO NOTHING RETURNING "createdAt" INTO stamp;
      IF stamp IS NULL THEN result_status := 'SKIPPED'; note := 'Abo ist bereits eingetragen.';
      ELSE change_set := jsonb_build_object('providerId', (p->>'providerId')::integer, 'createdAt', stamp); END IF;

    WHEN 'VIEW' THEN
      IF EXISTS (SELECT 1 FROM public."SavedLibraryView" WHERE "userId"=owner_id AND name=p->>'name') THEN
        result_status := 'SKIPPED'; note := 'Eine Ansicht mit diesem Namen gibt es bereits.';
      ELSIF (SELECT count(*) FROM public."SavedLibraryView" WHERE "userId"=owner_id) >= 50 THEN
        result_status := 'SKIPPED'; note := 'Höchstens 50 gespeicherte Ansichten.';
      ELSE
        INSERT INTO public."SavedLibraryView" (id,"userId",name,version,filters)
          VALUES (gen_random_uuid(), owner_id, left(p->>'name',60), coalesce((p->>'version')::integer,1), p->'filters')
          RETURNING id INTO new_id;
        change_set := jsonb_build_object('viewId', new_id);
      END IF;

    ELSE
      result_status := 'SKIPPED'; note := 'Unbekannter Archivbereich.';
    END CASE;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_text_representation
    OR string_data_right_truncation OR numeric_value_out_of_range OR invalid_datetime_format
    OR datetime_field_overflow OR foreign_key_violation OR invalid_parameter_value THEN
    result_status := 'SKIPPED'; note := 'Ungültige Werte im Archiv.'; change_set := NULL;
  END;
  UPDATE public."ImportExtra" SET status=result_status, message=note, changes=change_set WHERE id=extra_id;
END $$;

CREATE OR REPLACE FUNCTION taleshelf_transfer_undo_extra(extra_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE x public."ImportExtra"; j public."DataTransfer"; c jsonb; owner_id uuid; f text; image jsonb;
BEGIN
  SELECT * INTO STRICT x FROM public."ImportExtra" WHERE id=extra_id FOR UPDATE;
  SELECT * INTO STRICT j FROM public."DataTransfer" WHERE id=x."transferId" FOR UPDATE;
  IF j.kind<>'IMPORT' OR j.status<>'UNDOING' OR x.status<>'APPLIED' THEN RETURN; END IF;
  owner_id := j."userId"; c := coalesce(x.changes, '{}');
  CASE x.kind
  WHEN 'SETTINGS' THEN
    -- Field by field, and only where the value is still the restored one.
    FOR f IN SELECT jsonb_object_keys(c->'before') LOOP
      EXECUTE format('UPDATE public."User" u SET %1$I = (jsonb_populate_record(NULL::public."User", $1)).%1$I
        WHERE id = $2 AND to_jsonb(u.%1$I) IS NOT DISTINCT FROM $3', f)
        USING c->'before', owner_id, c->'after'->f;
    END LOOP;
  WHEN 'PLAN' THEN
    FOR f IN SELECT jsonb_object_keys(c->'before') LOOP
      EXECUTE format('UPDATE public."UserMediaEntry" e SET %1$I = (jsonb_populate_record(NULL::public."UserMediaEntry", $1)).%1$I
        WHERE "userId" = $2 AND "mediaId" = $3 AND to_jsonb(e.%1$I) IS NOT DISTINCT FROM $4', f)
        USING c->'before', owner_id, (c->>'mediaId')::uuid, c->'after'->f;
    END LOOP;
  WHEN 'BOOK' THEN
    -- Kept once edited (the revision counts own changes).
    DELETE FROM public."BookEntry" WHERE "userId"=owner_id AND "workId"=(c->>'workId')::uuid AND revision=1;
    -- Books that were here before only lose the restored place, unless sorted again since.
    UPDATE public."BookEntry" SET "favoritePosition"=NULL WHERE "userId"=owner_id
      AND "workId"=(c->>'orderedWorkId')::uuid AND "favoritePosition"=(c->>'favoritePosition')::integer;
  WHEN 'BOOK_LIST' THEN
    DELETE FROM public."BookList" WHERE id=(c->>'listId')::uuid AND "ownerId"=owner_id
      AND "updatedAt"=(c->>'updatedAt')::timestamptz;
  WHEN 'BOOK_GOAL' THEN
    DELETE FROM public."BookGoal" WHERE id=(c->>'goalId')::uuid AND "userId"=owner_id
      AND "updatedAt"=(c->>'updatedAt')::timestamptz;
  WHEN 'FOLLOW' THEN
    DELETE FROM public."Follow" WHERE "followerId"=owner_id AND "followingId"=(c->>'userId')::uuid;
  WHEN 'BLOCK' THEN
    DELETE FROM public."Block" WHERE "blockerId"=owner_id AND "blockedId"=(c->>'userId')::uuid;
    FOR image IN SELECT value FROM jsonb_array_elements(coalesce(c->'follows','[]')) LOOP
      INSERT INTO public."Follow" SELECT * FROM jsonb_populate_record(NULL::public."Follow", image) ON CONFLICT DO NOTHING;
    END LOOP;
    FOR image IN SELECT value FROM jsonb_array_elements(coalesce(c->'friendships','[]')) LOOP
      INSERT INTO public."Friendship" SELECT * FROM jsonb_populate_record(NULL::public."Friendship", image) ON CONFLICT DO NOTHING;
    END LOOP;
  WHEN 'FAVORITE' THEN
    DELETE FROM public."FavoriteEntity" WHERE id=(c->>'favoriteId')::uuid AND "userId"=owner_id;
  WHEN 'PERSON_RATING' THEN
    DELETE FROM public."PersonRating" WHERE id=(c->>'ratingId')::uuid AND "userId"=owner_id
      AND "updatedAt"=(c->>'updatedAt')::timestamptz;
  WHEN 'BOOKMARK' THEN
    DELETE FROM public."SeriesBookmark" WHERE "userId"=owner_id AND "mediaId"=(c->>'mediaId')::uuid
      AND "updatedAt"=(c->>'updatedAt')::timestamptz;
  WHEN 'MUTE_SEED', 'MUTE_GENRE' THEN
    DELETE FROM public."ForYouMute" WHERE "userId"=owner_id AND kind=c->>'kind' AND key=c->>'key';
  WHEN 'SUBSCRIPTION' THEN
    DELETE FROM public."StreamingSubscription" WHERE "userId"=owner_id AND "providerId"=(c->>'providerId')::integer
      AND "createdAt"=(c->>'createdAt')::timestamptz;
  WHEN 'VIEW' THEN
    DELETE FROM public."SavedLibraryView" WHERE id=(c->>'viewId')::uuid AND "userId"=owner_id;
  ELSE NULL;
  END CASE;
  UPDATE public."ImportExtra" SET status='UNDONE' WHERE id=extra_id;
END $$;

REVOKE ALL ON FUNCTION taleshelf_transfer_apply(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION taleshelf_transfer_undo(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION taleshelf_transfer_apply_extra(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION taleshelf_transfer_undo_extra(uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT EXECUTE ON FUNCTION taleshelf_transfer_apply(uuid),
      taleshelf_transfer_undo(uuid),
      taleshelf_transfer_apply_extra(uuid),
      taleshelf_transfer_undo_extra(uuid) TO taleshelf_worker;
  END IF;
END $$;
