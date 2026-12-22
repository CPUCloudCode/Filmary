-- Taleshelf archive restore beyond the film/TV library: settings, books, social connections and
-- planning. Each item is previewed, applied and undone individually; nothing is overwritten
-- (settings restore keeps a before-image, everything else is only created when missing).
-- Spreadsheet export additionally carries episode progress and season ratings.

CREATE TABLE "ImportExtra" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "transferId" uuid NOT NULL REFERENCES "DataTransfer"(id) ON DELETE CASCADE,
  position integer NOT NULL,
  area varchar(16) NOT NULL CHECK (area IN ('settings','books','social','planning')),
  kind varchar(16) NOT NULL,
  payload jsonb NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'PENDING',
  message text,
  changes jsonb
);
CREATE UNIQUE INDEX "ImportExtra_transferId_position_key" ON "ImportExtra" ("transferId", position);
CREATE INDEX "ImportExtra_transferId_status_idx" ON "ImportExtra" ("transferId", status);

-- Resolves an archived book (work id, Open Library id, ISBNs) to a work of this catalog.
CREATE OR REPLACE FUNCTION taleshelf_archive_book_work(b jsonb) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE wid uuid;
BEGIN
  IF coalesce(b->>'workId','') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
    SELECT id INTO wid FROM public."BookWork" WHERE id=(b->>'workId')::uuid;
  END IF;
  IF wid IS NULL AND coalesce(b->>'openLibraryId','')<>'' THEN
    SELECT id INTO wid FROM public."BookWork" WHERE "openLibraryId"=b->>'openLibraryId';
  END IF;
  IF wid IS NULL AND jsonb_typeof(b->'isbns')='array' THEN
    SELECT e."workId" INTO wid FROM public."BookIsbn" i JOIN public."BookEdition" e ON e.id=i."editionId"
      WHERE i.isbn IN (SELECT jsonb_array_elements_text(b->'isbns')) ORDER BY i.isbn LIMIT 1;
  END IF;
  RETURN wid;
END $$;

CREATE OR REPLACE FUNCTION taleshelf_transfer_apply_extra(extra_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE x public."ImportExtra"; j public."DataTransfer"; p jsonb; owner_id uuid;
  vis public."Visibility"; result_status text := 'APPLIED'; note text; change_set jsonb;
  before_row jsonb; after_row jsonb; target public."User"; wid uuid; eid uuid; new_id uuid;
  media_id uuid; item jsonb; missing integer := 0; stamp timestamptz; deleted jsonb;
  settings_fields text[] := ARRAY['quickAdd','blindRatings','criteriaAutoScore','episodeShield','strictSpoilers',
    'statsLayout','notificationSettings','timezone','digestHour','locale','accent','scoreFormat',
    'streamingRegion','streamingVisibility','bio'];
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
        INSERT INTO public."BookEntry" ("userId","workId","editionId",status,rating,"pagesRead","totalPages",
            "rereadCount",favorite,notes,criteria,visibility,"startedAt","completedAt","updatedAt")
          VALUES (owner_id, wid, eid, coalesce(p->>'status','PLANNING'), (p->>'rating')::integer,
            coalesce((p->>'pagesRead')::integer,0), (p->>'totalPages')::integer, coalesce((p->>'rereadCount')::integer,0),
            coalesce((p->>'favorite')::boolean,false), left(coalesce(p->>'notes',''),10000),
            CASE WHEN jsonb_typeof(p->'criteria')='object' THEN p->'criteria' ELSE '{}' END, vis,
            (p->>'startedAt')::date, (p->>'completedAt')::date, now())
          ON CONFLICT ("userId","workId") DO NOTHING RETURNING "updatedAt" INTO stamp;
        IF stamp IS NULL THEN result_status := 'SKIPPED'; note := 'Buch steht bereits in deiner Bibliothek.';
        ELSE change_set := jsonb_build_object('workId', wid); END IF;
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
        AND NOT (output_format IN ('trakt','spreadsheet') AND spec[1] = 'SeasonRating');
      CONTINUE WHEN output_format = 'trakt' AND spec[1] = 'Review';
      CONTINUE WHEN output_format = 'simkl' AND spec[1] = 'Review';
      EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) || %s),''[]'') FROM public.%I t
        JOIN public."Media" m ON m.id = t."mediaId" WHERE t.%I = $1 AND m.type = ANY($2)',
        CASE WHEN spec[1] IN ('RatingChange','SeasonRating') THEN 'jsonb_build_object(''title'', m.title)'
          ELSE '''{}''::jsonb' END, spec[1], spec[2])
        INTO rows USING owner_id, media_types;
      result := result || jsonb_build_object(spec[1], rows);
    END LOOP;
    IF sections ? 'series' AND output_format IN ('archive','simkl','trakt','spreadsheet') THEN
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

REVOKE ALL ON FUNCTION taleshelf_transfer_apply_extra(uuid), taleshelf_transfer_undo_extra(uuid),
  taleshelf_archive_book_work(jsonb) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='taleshelf_worker') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "ImportExtra" TO taleshelf_worker;
    GRANT EXECUTE ON FUNCTION taleshelf_transfer_apply_extra(uuid), taleshelf_transfer_undo_extra(uuid) TO taleshelf_worker;
  END IF;
END $$;
