-- Local database verification. Every fixture and role change is rolled back.
BEGIN;
CREATE TEMP TABLE route_fixture (owner_id uuid, peer_id uuid, media_id uuid, goal_id uuid, job_id uuid);
GRANT SELECT ON route_fixture TO taleshelf_worker;
CREATE FUNCTION pg_temp.route_texts(title text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('en', jsonb_build_object('title',title,'description','','sourceUrl',NULL))
$$;
DO $$
DECLARE owner_id uuid := gen_random_uuid(); peer_id uuid := gen_random_uuid();
  media_id uuid := gen_random_uuid(); goal_id uuid := gen_random_uuid(); other_id uuid := gen_random_uuid(); job_id uuid := gen_random_uuid();
  first_id uuid := gen_random_uuid(); second_id uuid := gen_random_uuid(); steps jsonb; bad jsonb;
BEGIN
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (owner_id,'https://test.invalid',owner_id::text,'vr_'||substr(replace(owner_id::text,'-',''),1,18),'Route fixture',now()),
    (peer_id,'https://test.invalid',peer_id::text,'vr_'||substr(replace(peer_id::text,'-',''),1,18),'Route peer',now());
  INSERT INTO "Media" (id,type,title,"originalTitle",language,region) VALUES
    (media_id,'MOVIE','Route SQL film','Route SQL film','de-DE','DE'),
    (other_id,'MOVIE','Route SQL sequel','Route SQL sequel','de-DE','DE'),
    (goal_id,'MOVIE','Route SQL goal','Route SQL goal','de-DE','DE');
  steps := jsonb_build_array(
    jsonb_build_object('kind','movie','mediaId',media_id,'optional',false,'notes','{}'::jsonb),
    jsonb_build_object('kind','movie','mediaId',other_id,'optional',false,'notes','{}'::jsonb));
  INSERT INTO "ViewingRoute" (id,"goalId","authorId",language,texts,steps,status,"publishedAt","replacesId") VALUES
    (first_id,goal_id,owner_id,'en',pg_temp.route_texts('Own old version'),steps,'SUPERSEDED',now(),NULL),
    (second_id,goal_id,owner_id,'en',pg_temp.route_texts('Own published route'),steps,'APPROVED',now(),first_id),
    (gen_random_uuid(),goal_id,owner_id,'en',pg_temp.route_texts('Own open proposal'),steps,'PENDING',NULL,second_id),
    (gen_random_uuid(),goal_id,peer_id,'en',pg_temp.route_texts('Foreign open proposal'),steps,'PENDING',NULL,NULL);
  -- Routes from before translations may lack English; the original language never may.
  INSERT INTO "ViewingRoute" (id,"goalId","authorId",language,texts,steps) VALUES (gen_random_uuid(),goal_id,peer_id,'de',
    jsonb_build_object('de', pg_temp.route_texts('Nur auf Deutsch')->'en'),steps);
  FOREACH bad IN ARRAY ARRAY[
    '{}'::jsonb, '[]'::jsonb, 'null'::jsonb,
    pg_temp.route_texts('Only English'),
    jsonb_build_object('de', pg_temp.route_texts('ab')->'en'),
    jsonb_build_object('de', pg_temp.route_texts('Portugiesisch')->'en', 'pt', pg_temp.route_texts('Rota')->'en'),
    jsonb_build_object('de', jsonb_build_object('title','Quelle','description','','sourceUrl','http://example.org'))
  ] LOOP
    BEGIN
      INSERT INTO "ViewingRoute" (id,"goalId","authorId",language,texts,steps)
        VALUES (gen_random_uuid(),goal_id,peer_id,'de',bad,steps);
      RAISE EXCEPTION 'Invalid texts accepted: %', bad;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  -- A route leads somewhere and has a step on the way.
  BEGIN
    INSERT INTO "ViewingRoute" (id,"authorId",language,texts,steps)
      VALUES (gen_random_uuid(),peer_id,'en',pg_temp.route_texts('Without a goal'),steps);
    RAISE EXCEPTION 'A route without a goal was accepted';
  EXCEPTION WHEN not_null_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "ViewingRoute" (id,"goalId","authorId",language,texts,steps)
      VALUES (gen_random_uuid(),goal_id,peer_id,'en',pg_temp.route_texts('Without steps'),'[]');
    RAISE EXCEPTION 'A route without steps was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- An own update counts once; proposals do not count.
  ASSERT (SELECT routes FROM "UserAuraSignal" WHERE "userId" = owner_id) = 1, 'Wrong Aura route count';
  ASSERT (SELECT routes FROM "UserAuraSignal" WHERE "userId" = peer_id) = 0, 'Proposal counted for Aura';
  BEGIN
    INSERT INTO "ViewingRoute" ("id","goalId","authorId",language,texts,steps,status,"publishedAt","replacesId")
      VALUES (gen_random_uuid(),goal_id,peer_id,'en',pg_temp.route_texts('Second successor'),steps,'APPROVED',now(),first_id);
    RAISE EXCEPTION 'A route got two published successors';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  -- Someone else's update leaves the credit for the earlier version with its author.
  UPDATE "ViewingRoute" SET "authorId" = peer_id WHERE id = second_id;
  ASSERT (SELECT routes FROM "UserAuraSignal" WHERE "userId" = owner_id) = 1, 'Superseded route lost';
  ASSERT (SELECT routes FROM "UserAuraSignal" WHERE "userId" = peer_id) = 1, 'New version not counted';
  UPDATE "ViewingRoute" SET "authorId" = owner_id WHERE id = second_id;
  INSERT INTO "DataTransfer" (id,"userId",kind,filename,fingerprint,"expiresAt","updatedAt")
    VALUES (job_id,owner_id,'EXPORT','routes-fixture.zip',job_id::text,now()+interval '1 minute',now());
  INSERT INTO route_fixture VALUES (owner_id,peer_id,media_id,goal_id,job_id);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE result jsonb; fixture record;
BEGIN
  IF has_table_privilege(current_user, '"ViewingRoute"', 'SELECT') OR
     has_table_privilege(current_user, '"ViewingRouteReview"', 'SELECT') THEN
    RAISE EXCEPTION 'Worker can read viewing routes';
  END IF;
  SELECT * INTO STRICT fixture FROM route_fixture;
  result := taleshelf_transfer_export(fixture.job_id);
  IF jsonb_array_length(result->'ViewingRoute') <> 3 THEN RAISE EXCEPTION 'Incorrect route scope'; END IF;
  IF result::text LIKE '%Foreign open proposal%' THEN RAISE EXCEPTION 'Foreign proposal leaked'; END IF;
  IF NOT result->'Media' @> jsonb_build_array(jsonb_build_object('id', fixture.media_id),
    jsonb_build_object('id', fixture.goal_id)) THEN
    RAISE EXCEPTION 'Titles of route steps or goals missing';
  END IF;
END $$;
RESET ROLE;
DO $$
DECLARE fixture record;
BEGIN
  SELECT * INTO STRICT fixture FROM route_fixture;
  DELETE FROM "User" WHERE id = fixture.owner_id;
  ASSERT NOT EXISTS (SELECT FROM "ViewingRoute" WHERE texts->'en'->>'title' = 'Own open proposal'), 'Open proposal retained';
  ASSERT (SELECT count(*) FROM "ViewingRoute" WHERE texts->'en'->>'title' IN ('Own published route','Own old version')
    AND "authorId" IS NULL) = 2, 'Published route deleted with the account';
  ASSERT EXISTS (SELECT FROM "ViewingRoute" WHERE texts->'en'->>'title' = 'Foreign open proposal'), 'Foreign proposal deleted';
END $$;
ROLLBACK;
