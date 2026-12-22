-- Series are completed once every aired regular episode is seen, also while they are still
-- running ("caught up"). Before, only ended or cancelled series were completed automatically.

-- 1. Imports follow the same rule (Netflix, Trakt, archives, spreadsheets).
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

-- 2. Completed running series still count as tracked: the worker keeps loading their new
--    episodes (calendar refresh), so a new episode can reopen them.
CREATE OR REPLACE VIEW "LibraryMediaSignal" AS
  SELECT e."mediaId", m."type",
         count(*)::int AS "entries",
         count(*) FILTER (WHERE e."status" IN ('WATCHING', 'REWATCHING', 'PLANNING', 'ON_HOLD')
           OR (e."status" = 'COMPLETED' AND m."type" = 'TV'
             AND coalesce(m."productionStatus", '') NOT IN ('Ended', 'Canceled', 'Released')))::int AS "tracking"
  FROM "UserMediaEntry" e
  JOIN "Media" m ON m."id" = e."mediaId"
  WHERE e."status" IS NOT NULL
  GROUP BY e."mediaId", m."type";

-- 3. A new episode of a caught-up running series puts it back on "watching". Only series that
--    were caught up when completed (every unseen aired episode aired afterwards) and only for
--    episodes of the last 30 days, so long-abandoned completed shows are left alone.
CREATE OR REPLACE FUNCTION taleshelf_reopen_caught_up_series() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE changed integer;
BEGIN
  WITH unseen AS (
    SELECT e.id AS entry_id, min(x."airDate") AS first_unseen
    FROM public."UserMediaEntry" e
    JOIN public."Media" m ON m.id = e."mediaId"
    JOIN public."Episode" x ON x."mediaId" = m.id
    JOIN public."Season" s ON s.id = x."seasonId" AND s.number > 0
    WHERE e.status = 'COMPLETED' AND m.type = 'TV'
      AND coalesce(m."productionStatus", '') NOT IN ('Ended', 'Canceled', 'Released')
      AND x."airDate" <= current_date
      AND NOT EXISTS (SELECT 1 FROM public."EpisodeProgress" pr
        WHERE pr."userId" = e."userId" AND pr."episodeId" = x.id)
    GROUP BY e.id)
  UPDATE public."UserMediaEntry" e SET status = 'WATCHING', "updatedAt" = now()
  FROM unseen u
  WHERE e.id = u.entry_id
    AND u.first_unseen > coalesce(e."completedAt", (e."updatedAt" AT TIME ZONE 'UTC')::date)
    AND u.first_unseen > current_date - 30;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END $$;
REVOKE ALL ON FUNCTION taleshelf_reopen_caught_up_series() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_app') THEN
    REVOKE ALL ON FUNCTION taleshelf_reopen_caught_up_series() FROM taleshelf_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT EXECUTE ON FUNCTION taleshelf_reopen_caught_up_series() TO taleshelf_worker;
  END IF;
END
$$;

-- 4. Existing entries: series on "watching" with every aired regular episode seen are completed
--    (same counting as the progress: imported seasons by aired episodes, others by their size).
WITH counted AS (
  SELECT e.id,
    (SELECT coalesce(sum(CASE WHEN s."episodesImportedAt" IS NOT NULL THEN
        (SELECT count(*) FROM "Episode" x WHERE x."seasonId" = s.id AND x."airDate" <= current_date)
        ELSE coalesce(s."episodeCount", 0) END), 0)
      FROM "Season" s WHERE s."mediaId" = e."mediaId" AND s.number > 0) AS total,
    (SELECT count(*) FROM "EpisodeProgress" pr JOIN "Episode" x ON x.id = pr."episodeId"
      JOIN "Season" s ON s.id = x."seasonId"
      WHERE pr."userId" = e."userId" AND x."mediaId" = e."mediaId" AND s.number > 0) AS watched,
    (SELECT max(pr."completedAt") FROM "EpisodeProgress" pr JOIN "Episode" x ON x.id = pr."episodeId"
      WHERE pr."userId" = e."userId" AND x."mediaId" = e."mediaId") AS last_seen
  FROM "UserMediaEntry" e JOIN "Media" m ON m.id = e."mediaId"
  WHERE e.status = 'WATCHING' AND m.type = 'TV')
UPDATE "UserMediaEntry" e
SET status = 'COMPLETED', "completedAt" = coalesce(e."completedAt", c.last_seen::date)
FROM counted c
WHERE e.id = c.id AND c.total > 0 AND c.watched >= c.total;
