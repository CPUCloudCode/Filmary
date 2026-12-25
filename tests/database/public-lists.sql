-- Local database verification. Every fixture and role change is rolled back.
BEGIN;
CREATE FUNCTION pg_temp.wording(title text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('en', jsonb_build_object('title', title, 'description', '', 'sourceUrl', NULL)) $$;
CREATE TEMP TABLE list_fixture (owner_id uuid, peer_id uuid, media_id uuid, proposed_id uuid, job_id uuid, open_id uuid);
GRANT SELECT ON list_fixture TO taleshelf_worker;
DO $$
DECLARE owner_id uuid := gen_random_uuid(); peer_id uuid := gen_random_uuid();
  media_id uuid := gen_random_uuid(); other_id uuid := gen_random_uuid(); proposed_id uuid := gen_random_uuid();
  job_id uuid := gen_random_uuid(); list_id uuid := gen_random_uuid(); official_id uuid := gen_random_uuid();
  open_id uuid := gen_random_uuid(); own_id uuid := gen_random_uuid(); items jsonb; bad jsonb;
BEGIN
  ASSERT EXISTS (SELECT FROM "Community" WHERE slug = 'public_lists' AND official), 'List community missing';
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (owner_id,'https://test.invalid',owner_id::text,'pl_'||substr(replace(owner_id::text,'-',''),1,18),'List fixture',now()),
    (peer_id,'https://test.invalid',peer_id::text,'pl_'||substr(replace(peer_id::text,'-',''),1,18),'List peer',now());
  INSERT INTO "Media" (id,type,title,"originalTitle",language,region) VALUES
    (media_id,'MOVIE','List SQL film','List SQL film','de-DE','DE'),
    (other_id,'MOVIE','List SQL sequel','List SQL sequel','de-DE','DE'),
    (proposed_id,'MOVIE','List SQL proposed','List SQL proposed','de-DE','DE');
  INSERT INTO "CustomList" (id,"userId",name,"updatedAt") VALUES (own_id,owner_id,'List SQL own',now());
  items := jsonb_build_array(jsonb_build_object('kind','media','id',media_id),
    jsonb_build_object('kind','media','id',proposed_id));
  INSERT INTO "PublicList" (id,kind,language,texts,"authorId","customListId") VALUES
    (list_id,'COMMUNITY','en',pg_temp.wording('Own published list'),owner_id,own_id);
  INSERT INTO "PublicList" (id,kind,language,texts) VALUES
    (official_id,'OFFICIAL','en',pg_temp.wording('SQL Fixture Universe'));
  INSERT INTO "PublicListItem" (id,"listId",position,"mediaId") VALUES
    (gen_random_uuid(),list_id,0,media_id),(gen_random_uuid(),list_id,1,other_id);
  INSERT INTO "PublicListProposal" (id,"listId",kind,"authorId",language,texts,items,status) VALUES
    (gen_random_uuid(),list_id,'COMMUNITY',owner_id,'en',pg_temp.wording('Own approved proposal'),items,'APPROVED'),
    (open_id,official_id,'OFFICIAL',owner_id,'en',pg_temp.wording('Own open proposal'),items,'PENDING'),
    (gen_random_uuid(),official_id,'OFFICIAL',peer_id,'en',pg_temp.wording('Foreign open proposal'),items,'PENDING');
  INSERT INTO "PublicListReview" ("proposalId","reviewerId",revision,verdict) VALUES (open_id,peer_id,1,'APPROVE');
  INSERT INTO "PublicListSave" ("userId","listId") VALUES (owner_id,official_id),(peer_id,list_id);

  BEGIN
    INSERT INTO "PublicList" (id,kind,language,texts)
      VALUES (gen_random_uuid(),'OFFICIAL','en',pg_temp.wording('sql fixture UNIVERSE'));
    RAISE EXCEPTION 'Two official lists share a title';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "PublicList" (id,kind,language,texts,"authorId","customListId")
      VALUES (gen_random_uuid(),'COMMUNITY','en',pg_temp.wording('Published twice'),owner_id,own_id);
    RAISE EXCEPTION 'An own list was published twice';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "PublicListProposal" (id,"listId",kind,"authorId",language,texts,items)
      VALUES (gen_random_uuid(),official_id,'OFFICIAL',owner_id,'en',pg_temp.wording('Second open proposal'),items);
    RAISE EXCEPTION 'Two open proposals for one list';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "PublicList" (id,kind,language,texts,"authorId")
      VALUES (gen_random_uuid(),'OFFICIAL','en',pg_temp.wording('Owned official'),owner_id);
    RAISE EXCEPTION 'An official list got an owner';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE "PublicList" SET tags = ARRAY['a','b','c','d','e','f'] WHERE id = list_id;
    RAISE EXCEPTION 'Too many tags accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE "PublicList" SET tags = ARRAY['universe'] WHERE id = list_id;
  -- Only a request for a published list to become official keeps the own list with an official kind.
  BEGIN
    INSERT INTO "PublicListProposal" (id,"listId",kind,"authorId",language,texts,items,"baseVersion","customListId")
      VALUES (gen_random_uuid(),list_id,'OFFICIAL',owner_id,'en',pg_temp.wording('No promotion'),items,1,own_id);
    RAISE EXCEPTION 'An own list behind an official proposal';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "PublicListProposal" (id,kind,"authorId",language,texts,items,promotion)
      VALUES (gen_random_uuid(),'OFFICIAL',owner_id,'en',pg_temp.wording('Nothing to promote'),items,true);
    RAISE EXCEPTION 'A promotion without a published list';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "PublicListProposal" (id,"listId",kind,"authorId",language,texts,items,"baseVersion","customListId",promotion)
      VALUES (gen_random_uuid(),list_id,'OFFICIAL',owner_id,'en',pg_temp.wording('Promotion'),items,1,own_id,true);
    -- Undone again, so that the export below stays as it is.
    RAISE EXCEPTION USING ERRCODE = 'ZZ001';
  EXCEPTION WHEN SQLSTATE 'ZZ001' THEN NULL;
  END;
  BEGIN
    INSERT INTO "PublicListReview" ("proposalId","reviewerId",revision,verdict) VALUES (open_id,owner_id,1,'REJECT');
    RAISE EXCEPTION 'Rejected without a reason';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- English and the original language always exist, and only known languages with valid texts.
  FOREACH bad IN ARRAY ARRAY[
    jsonb_build_object('language','de','texts',pg_temp.wording('No original')),
    jsonb_build_object('language','de','texts',jsonb_build_object('de',pg_temp.wording('No English')->'en')),
    jsonb_build_object('language','en','texts',pg_temp.wording('Unknown') || jsonb_build_object('pt',pg_temp.wording('Unknown')->'en')),
    jsonb_build_object('language','en','texts',pg_temp.wording('ab')),
    jsonb_build_object('language','en','texts',jsonb_set(pg_temp.wording('Bad source'),'{en,sourceUrl}','"http://example.com"')),
    jsonb_build_object('language','en','texts',jsonb_set(pg_temp.wording('Long'),'{en,description}',to_jsonb(repeat('x',501))))]
  LOOP
    BEGIN
      INSERT INTO "PublicList" (id,kind,language,texts)
        VALUES (gen_random_uuid(),'COMMUNITY',bad->>'language',bad->'texts');
      RAISE EXCEPTION 'Invalid texts accepted: %', bad;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  INSERT INTO "DataTransfer" (id,"userId",kind,filename,fingerprint,"expiresAt","updatedAt")
    VALUES (job_id,owner_id,'EXPORT','lists-fixture.zip',job_id::text,now()+interval '1 minute',now());
  INSERT INTO list_fixture VALUES (owner_id,peer_id,media_id,proposed_id,job_id,open_id);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE result jsonb; fixture record;
BEGIN
  IF has_table_privilege(current_user, '"PublicListProposal"', 'SELECT') OR
     has_table_privilege(current_user, '"PublicListSave"', 'SELECT') OR
     has_table_privilege(current_user, '"PublicListReview"', 'SELECT') THEN
    RAISE EXCEPTION 'Worker can read list proposals';
  END IF;
  SELECT * INTO STRICT fixture FROM list_fixture;
  result := taleshelf_transfer_export(fixture.job_id);
  IF jsonb_array_length(result->'PublicList') <> 1 OR jsonb_array_length(result->'PublicListItem') <> 2
    OR jsonb_array_length(result->'PublicListProposal') <> 2 THEN
    RAISE EXCEPTION 'Incorrect list scope';
  END IF;
  IF jsonb_array_length(result->'PublicListSave') <> 1
    OR result->'PublicListSave'->0->>'title' <> 'SQL Fixture Universe' THEN RAISE EXCEPTION 'Incorrect saved lists'; END IF;
  IF jsonb_array_length(result->'PublicListReview') <> 0 THEN RAISE EXCEPTION 'Foreign review leaked'; END IF;
  IF result->'PublicList'->0->'texts'->'en'->>'title' <> 'Own published list'
    OR result->'PublicList'->0->'tags'->>0 IS DISTINCT FROM 'universe'
    OR result->'PublicList'->0->>'language' <> 'en' THEN RAISE EXCEPTION 'Texts of lists missing'; END IF;
  IF result::text LIKE '%Foreign open proposal%' THEN RAISE EXCEPTION 'Foreign proposal leaked'; END IF;
  IF NOT result->'Media' @> jsonb_build_array(jsonb_build_object('id', fixture.media_id)) OR
     NOT result->'Media' @> jsonb_build_array(jsonb_build_object('id', fixture.proposed_id)) THEN
    RAISE EXCEPTION 'Titles of lists missing';
  END IF;
END $$;
RESET ROLE;
DO $$
DECLARE fixture record;
BEGIN
  SELECT * INTO STRICT fixture FROM list_fixture;
  DELETE FROM "User" WHERE id = fixture.owner_id;
  ASSERT NOT EXISTS (SELECT FROM "PublicListSave" WHERE "userId" = fixture.owner_id), 'Saved lists retained';
  ASSERT EXISTS (SELECT FROM "PublicListSave" WHERE "userId" = fixture.peer_id), 'Foreign saved list deleted';
  ASSERT NOT EXISTS (SELECT FROM "PublicListProposal" WHERE texts->'en'->>'title' = 'Own open proposal'), 'Open proposal retained';
  ASSERT EXISTS (SELECT FROM "PublicList" WHERE texts->'en'->>'title' = 'Own published list' AND "authorId" IS NULL
    AND "customListId" IS NULL), 'Published list not anonymous after account deletion';
  ASSERT EXISTS (SELECT FROM "PublicListProposal" WHERE texts->'en'->>'title' = 'Foreign open proposal'), 'Foreign proposal deleted';
  DELETE FROM "Media" WHERE id = fixture.media_id;
  ASSERT (SELECT count(*) FROM "PublicListItem" i JOIN "PublicList" l ON l.id = i."listId"
    WHERE l.texts->'en'->>'title' = 'Own published list') = 1, 'Deleted title left on a list';
END $$;
ROLLBACK;
