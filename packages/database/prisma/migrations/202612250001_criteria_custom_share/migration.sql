-- Rating criteria, second step (F05): own criteria and weights per set, criteria shown in
-- reviews, and anonymous community means per criterion for people who opt in.

-- Own criteria (random keys `x_…`), weights 1–3 and hidden built-in criteria per set. The API
-- validates the shape; the database only keeps it an object of bounded size.
ALTER TABLE "User" ADD COLUMN "criteriaSettings" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "User" ADD CONSTRAINT "User_criteriaSettings_check"
  CHECK (jsonb_typeof("criteriaSettings") = 'object' AND pg_column_size("criteriaSettings") <= 8192);
-- Opt-in: built-in criteria of public entries count anonymously in community means (from five
-- people per criterion on). Off by default; restores never switch it on.
ALTER TABLE "User" ADD COLUMN "criteriaShare" BOOLEAN NOT NULL DEFAULT false;

-- Reviews show the author's current criteria of the title only when the author asks for it.
ALTER TABLE "Review" ADD COLUMN "showCriteria" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BookReview" ADD COLUMN "showCriteria" BOOLEAN NOT NULL DEFAULT false;

-- Archive restore: own criteria settings come back with the other settings, so restored values
-- of own criteria keep their names, but only into an account without own criteria settings yet
-- (like the bio). The opt-in for community means is deliberately not restored.
CREATE OR REPLACE FUNCTION taleshelf_transfer_apply_extra(extra_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE x public."ImportExtra"; j public."DataTransfer"; p jsonb; owner_id uuid;
  vis public."Visibility"; result_status text := 'APPLIED'; note text; change_set jsonb;
  before_row jsonb; after_row jsonb; target public."User"; wid uuid; eid uuid; new_id uuid;
  media_id uuid; item jsonb; missing integer := 0; stamp timestamptz; deleted jsonb;
  settings_fields text[] := ARRAY['quickAdd','blindRatings','criteriaAutoScore','criteriaSettings','episodeShield','strictSpoilers',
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


REVOKE ALL ON FUNCTION taleshelf_transfer_apply_extra(uuid) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT EXECUTE ON FUNCTION taleshelf_transfer_apply_extra(uuid) TO taleshelf_worker;
  END IF;
END $$;
