-- Trakt import/export and Taleshelf archive restore: episode-level history, episode and season
-- ratings, exact viewing times, and "planned" entries that turn into watched ones on import.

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
  total_aired integer; watched_regular integer;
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
        INSERT INTO public."WatchEvent" (id,"userId","mediaId","watchedAt","runtimeMinutes","idempotencyKey",backfill)
          VALUES (gen_random_uuid(),j."userId",m.id,watch_time,coalesce(m."runtimeMinutes",0),actual_key,w->>'date' IS NULL)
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
        INSERT INTO public."WatchEvent" (id,"userId","mediaId","episodeId","watchedAt","runtimeMinutes","idempotencyKey",backfill)
          VALUES (gen_random_uuid(),j."userId",m.id,ep_id,watch_time,coalesce(ep_runtime,m."runtimeMinutes",0),actual_key,w->>'date' IS NULL)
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
  -- Same automation as tracking: a finished (ended/cancelled) show with every aired regular
  -- episode watched is completed.
  IF m.type='TV' AND cardinality(progress_ids)>0 AND coalesce(m."productionStatus",'') IN ('Ended','Canceled','Released') THEN
    SELECT coalesce(sum(CASE WHEN s."episodesImportedAt" IS NOT NULL THEN
        (SELECT count(*) FROM public."Episode" e WHERE e."seasonId"=s.id AND e."airDate"<=current_date)
        ELSE coalesce(s."episodeCount",0) END),0)
      INTO total_aired FROM public."Season" s WHERE s."mediaId"=m.id AND s.number>0;
    SELECT count(*) INTO watched_regular FROM public."EpisodeProgress" pr
      JOIN public."Episode" e ON e.id=pr."episodeId" JOIN public."Season" s ON s.id=e."seasonId"
      WHERE pr."userId"=j."userId" AND e."mediaId"=m.id AND s.number>0;
    IF total_aired>0 AND watched_regular>=total_aired THEN
      UPDATE public."UserMediaEntry" SET status='COMPLETED',"updatedAt"=now()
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
        favorite=old_entry.favorite,notes=old_entry.notes,"updatedAt"=old_entry."updatedAt"
        WHERE "userId"=j."userId" AND "mediaId"=r."mediaId";
    END IF;
  END IF;
  UPDATE public."ImportRow" SET status='UNDONE' WHERE id=row_id;
END $$;

-- Trakt export: series progress, season ratings and TV lists as for the archive.
CREATE OR REPLACE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  owner_id uuid;
  options jsonb;
  sections jsonb;
  output_format text;
  media_types public."MediaType"[] := ARRAY[]::public."MediaType"[];
  result jsonb := '{}'::jsonb;
  spec text[];
  rows jsonb;
  media_ids uuid[];
  episode_ids uuid[];
  work_ids uuid[];
  author_ids uuid[];
BEGIN
  SELECT "userId", t.options INTO STRICT owner_id, options FROM public."DataTransfer" t
    WHERE id = job_id AND kind = 'EXPORT' AND status = 'QUEUED' AND "expiresAt" > now() FOR UPDATE;
  output_format := coalesce(options->>'format', 'archive');
  sections := coalesce(options->'sections',
    '["movies","series","books","lists","social","planning","profile","support"]'::jsonb);
  IF sections ? 'movies' THEN media_types := array_append(media_types, 'MOVIE'); END IF;
  IF sections ? 'series' THEN media_types := array_append(media_types, 'TV'); END IF;

  SELECT jsonb_build_object('_timeZone', timezone) INTO result FROM public."User" WHERE id = owner_id;
  IF output_format = 'archive' AND sections ? 'profile' THEN
    SELECT result || jsonb_build_object('profile', to_jsonb(u) - ARRAY['issuer','subject','staffRoles'])
      INTO result FROM public."User" u WHERE id = owner_id;
    SELECT coalesce(jsonb_agg(to_jsonb(i) - 'data' || jsonb_build_object('base64', encode(data, 'base64'))), '[]')
      INTO rows FROM public."UserImage" i WHERE "userId" = owner_id;
    result := result || jsonb_build_object('UserImage', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(t) - ARRAY['upload','download']), '[]') INTO rows
      FROM public."DataTransfer" t WHERE t."userId" = owner_id AND t.id <> job_id;
    result := result || jsonb_build_object('DataTransfer', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') INTO rows FROM public."ImportRow" r
      JOIN public."DataTransfer" t ON t.id = r."transferId" WHERE t."userId" = owner_id;
    result := result || jsonb_build_object('ImportRow', rows);
    SELECT jsonb_build_object(
      'username', t.username, 'mode', t.mode, 'schedule', t.schedule,
      'syncRatings', t."syncRatings", 'syncFavorites', t."syncFavorites", 'syncWatchlist', t."syncWatchlist",
      'ratingsDirection', t."ratingsDirection", 'favoritesDirection', t."favoritesDirection",
      'watchlistDirection', t."watchlistDirection", 'initialPolicy', t."initialPolicy", 'conflictPolicy', t."conflictPolicy",
      'syncRemovals', t."syncRemovals", 'importReviews', t."importReviews", 'updateReviewDrafts', t."updateReviewDrafts",
      'reviewLanguage', t."reviewLanguage", 'showBadge', t."showBadge")
      INTO rows FROM public."TmdbConnection" t WHERE "userId" = owner_id;
    IF rows IS NOT NULL THEN result := result || jsonb_build_object('TmdbPreferences', rows); END IF;
    SELECT jsonb_build_object(
      'username', c.username, 'mode', c.mode, 'schedule', c.schedule, 'showBadge', c."showBadge",
      'syncReviews', c."syncReviews", 'syncLists', c."syncLists", 'syncGoals', c."syncGoals", 'syncFollows', c."syncFollows")
      INTO rows FROM public."HardcoverConnection" c WHERE "userId" = owner_id;
    IF rows IS NOT NULL THEN result := result || jsonb_build_object('HardcoverPreferences', rows); END IF;
  END IF;

  IF cardinality(media_types) > 0 THEN
    FOREACH spec SLICE 1 IN ARRAY ARRAY[
      ['UserMediaEntry','userId'], ['WatchEvent','userId'], ['Review','authorId'],
      ['RatingChange','userId'], ['ListActivity','userId'], ['SeasonRating','userId']
    ] LOOP
      CONTINUE WHEN output_format <> 'archive' AND spec[1] IN ('RatingChange','ListActivity','SeasonRating')
        AND NOT (output_format = 'trakt' AND spec[1] = 'SeasonRating');
      CONTINUE WHEN output_format = 'trakt' AND spec[1] = 'Review';
      CONTINUE WHEN output_format = 'simkl' AND spec[1] = 'Review';
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) || %s),''[]'') FROM public.%I t
        JOIN public."Media" m ON m.id = t."mediaId" WHERE t.%I = $1 AND m.type = ANY($2)',
        CASE WHEN spec[1] IN ('RatingChange','SeasonRating') THEN 'jsonb_build_object(''title'', m.title)'
          ELSE '''{}''::jsonb' END, spec[1], spec[2])
        INTO rows USING owner_id, media_types;
      result := result || jsonb_build_object(spec[1], rows);
    END LOOP;
    IF sections ? 'series' AND output_format IN ('archive','simkl','trakt') THEN
      SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]') INTO rows
        FROM public."EpisodeProgress" p WHERE "userId" = owner_id;
      result := result || jsonb_build_object('EpisodeProgress', rows);
    END IF;
  END IF;

  IF sections ? 'lists' AND output_format IN ('archive','letterboxd','trakt') THEN
    SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.position, l.id), '[]') INTO rows
      FROM public."CustomList" l WHERE "userId" = owner_id;
    result := result || jsonb_build_object('CustomList', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i."listId", i.position), '[]') INTO rows
      FROM public."CustomListItem" i JOIN public."CustomList" l ON l.id = i."listId"
      JOIN public."Media" m ON m.id = i."mediaId"
      WHERE l."userId" = owner_id AND (output_format IN ('archive','trakt') OR m.type = 'MOVIE');
    result := result || jsonb_build_object('CustomListItem', rows);
    IF output_format = 'archive' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'mediaId', e."mediaId", 'position', e."favoritePosition") ORDER BY e."favoritePosition", e.id), '[]')
        INTO rows FROM public."UserMediaEntry" e WHERE e."userId" = owner_id AND e.favorite;
      result := result || jsonb_build_object('FavoriteMedia', rows);
    END IF;
  END IF;

  FOREACH spec SLICE 1 IN ARRAY ARRAY[
    ['books','BookEntry','userId'], ['books','BookReview','authorId'],
    ['books','BookContribution','authorId'], ['books','BookReviewReport','reporterId'],
    ['books','BookList','ownerId'], ['books','BookGoal','userId'],
    ['lists','FavoriteEntity','userId'], ['lists','SavedLibraryView','userId'],
    ['social','PersonRating','userId'], ['social','ActivityReaction','userId'],
    ['social','ReviewLike','userId'], ['social','ReviewComment','authorId'],
    ['social','ReviewCommentVote','userId'], ['social','ReviewReport','reporterId'],
    ['social','Community','creatorId'], ['social','CommunityMember','userId'],
    ['social','CommunityJoinRequest','userId'], ['social','CommunityPost','authorId'],
    ['social','CommunityComment','authorId'], ['social','CommunityPostVote','userId'],
    ['social','CommunityCommentVote','userId'], ['social','CommunityReport','reporterId'],
    ['social','CommunitySave','userId'], ['social','CommunityPollVote','userId'],
    ['social','BookContributionReview','reviewerId'],
    ['planning','TheoryCapsule','userId'], ['planning','SeriesBookmark','userId'],
    ['planning','StreamingSubscription','userId'], ['planning','ForYouFeedback','userId'],
    ['planning','ForYouMute','userId'], ['planning','WatchPartyGuest','userId'],
    ['profile','Notification','userId'], ['profile','AuditEvent','userId'],
    ['profile','UserMilestone','userId'], ['profile','UserRanking','userId'],
    ['support','ImprovementIdea','authorId'], ['support','ImprovementVote','userId'],
    ['support','ImprovementComment','authorId']
  ] LOOP
    CONTINUE WHEN NOT (sections ? spec[1]);
    CONTINUE WHEN output_format <> 'archive' AND NOT
      (output_format = 'goodreads' AND spec[2] IN ('BookEntry','BookList'));
    IF spec[2] IN ('SeriesBookmark','ForYouFeedback') THEN
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object(''title'', m.title)),''[]'')
        FROM public.%I t JOIN public."Media" m ON m.id = t."mediaId" WHERE t.%I = $1',
        spec[2], spec[3]) INTO rows USING owner_id;
    ELSIF spec[2] = 'BookReviewReport' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(r) - ARRAY['reviewerId','decisionReason']), '[]') INTO rows
        FROM public."BookReviewReport" r WHERE "reporterId" = owner_id;
    ELSE
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)),''[]'') FROM public.%I t WHERE %I = $1',
        spec[2], spec[3]) INTO rows USING owner_id;
    END IF;
    result := result || jsonb_build_object(spec[2], rows);
  END LOOP;

  IF sections ? 'books' AND output_format IN ('archive','goodreads') THEN
    SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i."listId", i.position), '[]') INTO rows
      FROM public."BookListItem" i JOIN public."BookList" l ON l.id = i."listId" WHERE l."ownerId" = owner_id;
    result := result || jsonb_build_object('BookListItem', rows);
    IF output_format = 'archive' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(c) - 'data' || jsonb_build_object('base64', encode(data, 'base64'))), '[]')
        INTO rows FROM public."BookCoverUpload" c WHERE "uploaderId" = owner_id;
      result := result || jsonb_build_object('BookCoverUpload', rows);
    END IF;
    SELECT array_agg(DISTINCT (item->>'workId')::uuid) INTO work_ids
      FROM jsonb_each(result) AS entry(key, value)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN entry.key IN ('BookEntry','BookListItem','BookReview','BookContribution')
        THEN entry.value ELSE '[]' END) item WHERE item->>'workId' IS NOT NULL;
    SELECT coalesce(jsonb_agg(to_jsonb(w) - 'providerData'), '[]') INTO rows
      FROM public."BookWork" w WHERE id = ANY(work_ids);
    result := result || jsonb_build_object('BookWork', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(e) - 'providerData' || jsonb_build_object('isbns',
      (SELECT coalesce(jsonb_agg(i.isbn ORDER BY i.isbn), '[]') FROM public."BookIsbn" i WHERE i."editionId" = e.id))), '[]')
      INTO rows FROM public."BookEdition" e WHERE "workId" = ANY(work_ids);
    result := result || jsonb_build_object('BookEdition', rows);
    IF output_format = 'archive' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(s) - 'payload'), '[]') INTO rows
        FROM public."BookSource" s WHERE "workId" = ANY(work_ids);
      result := result || jsonb_build_object('BookSource', rows);
      SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'), array_agg(DISTINCT a."authorId")
        INTO rows, author_ids FROM public."BookWorkAuthor" a WHERE "workId" = ANY(work_ids);
      result := result || jsonb_build_object('BookWorkAuthor', rows);
      SELECT coalesce(jsonb_agg(to_jsonb(a) - 'sourceData'), '[]') INTO rows FROM public."BookAuthor" a
        WHERE id = ANY(author_ids) OR id IN
          (SELECT "bookAuthorId" FROM public."BookContribution" WHERE "authorId" = owner_id);
      result := result || jsonb_build_object('BookAuthor', rows);
    END IF;
  END IF;

  IF output_format = 'archive' AND sections ? 'social' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('username', u.username, 'createdAt', f."createdAt")), '[]')
      INTO rows FROM public."Follow" f JOIN public."User" u ON u.id = f."followingId" WHERE f."followerId" = owner_id;
    result := result || jsonb_build_object('following', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('username', u.username, 'createdAt', f."createdAt")), '[]')
      INTO rows FROM public."Follow" f JOIN public."User" u ON u.id = f."followerId" WHERE f."followingId" = owner_id;
    result := result || jsonb_build_object('followers', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('username', u.username, 'createdAt', b."createdAt")), '[]')
      INTO rows FROM public."Block" b JOIN public."User" u ON u.id = b."blockedId" WHERE b."blockerId" = owner_id;
    result := result || jsonb_build_object('blocking', rows);
    SELECT coalesce(jsonb_agg(
      (CASE WHEN f."requesterId" = owner_id THEN to_jsonb(f) - 'declinedAt' ELSE to_jsonb(f) END)
      || jsonb_build_object('username', u.username)), '[]') INTO rows FROM public."Friendship" f
      JOIN public."User" u ON u.id = CASE WHEN f."requesterId" = owner_id THEN f."recipientId" ELSE f."requesterId" END
      WHERE owner_id IN (f."requesterId", f."recipientId");
    result := result || jsonb_build_object('Friendship', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]') INTO rows FROM public."CommunityPoll" p
      JOIN public."CommunityPost" post ON post.id = p."postId" WHERE post."authorId" = owner_id;
    result := result || jsonb_build_object('CommunityPoll', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(o)), '[]') INTO rows FROM public."CommunityPollOption" o
      JOIN public."CommunityPost" post ON post.id = o."postId" WHERE post."authorId" = owner_id;
    result := result || jsonb_build_object('CommunityPollOption', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') INTO rows FROM public."CommunityReference" r
      LEFT JOIN public."CommunityPost" p ON p.id = r."postId"
      LEFT JOIN public."Community" c ON c.id = r."communityId"
      WHERE p."authorId" = owner_id OR c."creatorId" = owner_id;
    result := result || jsonb_build_object('CommunityReference', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(i) - 'data' || jsonb_build_object('base64', encode(data, 'base64'))), '[]')
      INTO rows FROM public."CommunityImage" i JOIN public."Community" c ON c.id = i."communityId"
      WHERE c."creatorId" = owner_id;
    result := result || jsonb_build_object('CommunityImage', rows);
    SELECT coalesce(jsonb_agg(
      CASE WHEN r."recipientId" = owner_id THEN to_jsonb(r) ELSE to_jsonb(r) - 'dismissedAt' END), '[]')
      INTO rows FROM public."MediaRecommendation" r
      WHERE owner_id IN (r."senderId", r."recipientId");
    result := result || jsonb_build_object('MediaRecommendation', rows);
  END IF;

  IF output_format = 'archive' AND sections ? 'planning' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'mediaId', e."mediaId", 'plannedAt', e."plannedAt", 'priority', e.priority,
      'snoozedUntil', e."snoozedUntil", 'bingeWait', e."bingeWait",
      'withFriends', e."withFriends", 'withNames', e."withNames")), '[]')
      INTO rows FROM public."UserMediaEntry" e WHERE e."userId" = owner_id AND
        (e."plannedAt" IS NOT NULL OR e.priority > 0 OR e."snoozedUntil" IS NOT NULL OR e."bingeWait"
         OR cardinality(e."withFriends") > 0 OR cardinality(e."withNames") > 0);
    result := result || jsonb_build_object('MediaPlan', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(f) - 'tokenHash'), '[]') INTO rows
      FROM public."CalendarFeed" f WHERE "userId" = owner_id;
    result := result || jsonb_build_object('CalendarFeed', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(s) - 'token'), '[]') INTO rows
      FROM public."YearReviewShare" s WHERE "userId" = owner_id;
    result := result || jsonb_build_object('YearReviewShare', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(p) - 'inviteToken'), '[]') INTO rows
      FROM public."WatchParty" p WHERE "hostId" = owner_id;
    result := result || jsonb_build_object('WatchParty', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(o)), '[]') INTO rows FROM public."WatchPartyOption" o
      JOIN public."WatchParty" p ON p.id = o."partyId" WHERE p."hostId" = owner_id;
    result := result || jsonb_build_object('WatchPartyOption', rows);
    SELECT coalesce(jsonb_agg(jsonb_build_object('partyId', g."partyId", 'username', u.username)), '[]')
      INTO rows FROM public."WatchPartyGuest" g JOIN public."WatchParty" p ON p.id = g."partyId"
      JOIN public."User" u ON u.id = g."userId" WHERE p."hostId" = owner_id;
    result := result || jsonb_build_object('WatchPartyGuestHandle', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(i) - 'tokenHash'), '[]') INTO rows
      FROM public."WatchPartyInvitee" i JOIN public."WatchParty" p ON p.id = i."partyId" WHERE p."hostId" = owner_id;
    result := result || jsonb_build_object('WatchPartyInvitee', rows);
  END IF;

  IF output_format = 'archive' AND sections ? 'support' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(t) - ARRAY['sourceKey','assigneeId']), '[]') INTO rows
      FROM public."SupportTicket" t WHERE "requesterId" = owner_id;
    result := result || jsonb_build_object('SupportTicket', rows);
    SELECT coalesce(jsonb_agg(to_jsonb(m)), '[]') INTO rows FROM public."SupportMessage" m
      JOIN public."SupportTicket" t ON t.id = m."ticketId" WHERE t."requesterId" = owner_id AND NOT m.internal;
    result := result || jsonb_build_object('SupportMessage', rows);
  END IF;

  -- Resolve catalog references from selected rows, never from unselected personal records.
  SELECT array_agg(DISTINCT value::uuid) INTO episode_ids FROM (
    SELECT item->>field AS value FROM jsonb_each(result) AS entry(key, value)
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN entry.key IN ('EpisodeProgress','WatchEvent','TheoryCapsule')
      THEN entry.value ELSE '[]' END) item
    CROSS JOIN unnest(ARRAY['episodeId','sourceEpisodeId','targetEpisodeId']) field
  ) refs WHERE value IS NOT NULL;
  IF cardinality(episode_ids) > 0 THEN
    SELECT coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('seasonNumber', s.number)), '[]') INTO rows
      FROM public."Episode" e JOIN public."Season" s ON s.id = e."seasonId" WHERE e.id = ANY(episode_ids);
    result := result || jsonb_build_object('Episode', rows);
  ELSIF output_format = 'archive' AND sections ? 'series' THEN
    result := result || jsonb_build_object('Episode', '[]'::jsonb);
  END IF;
  SELECT array_agg(DISTINCT value::uuid) INTO media_ids FROM (
    SELECT CASE
      WHEN entry.key = 'ForYouMute' AND item->>'kind' = 'SEED' THEN item->>'key'
      WHEN entry.key = 'FavoriteEntity' AND item->>'kind' = 'CHARACTER' THEN split_part(item->>'externalId', '_', 1)
      ELSE item->>'mediaId'
    END AS value
    FROM jsonb_each(result) AS entry(key, value)
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN entry.key IN (
      'UserMediaEntry','WatchEvent','Episode','Review','RatingChange','SeasonRating','ListActivity',
      'CustomListItem','FavoriteMedia','MediaPlan','TheoryCapsule','SeriesBookmark','WatchParty','MediaRecommendation',
      'CommunityReference','Notification','ForYouFeedback','ImportRow','ForYouMute','FavoriteEntity'
    ) THEN entry.value ELSE '[]' END) item
  ) refs WHERE value ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
  IF cardinality(media_types) > 0 OR sections ? 'lists' OR cardinality(media_ids) > 0 THEN
    SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('references',
      (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') FROM public."ExternalReference" r WHERE r."mediaId" = m.id))), '[]')
      INTO rows FROM public."Media" m WHERE m.id = ANY(media_ids);
    result := result || jsonb_build_object('Media', rows);
  END IF;
  RETURN result;
END $$;
