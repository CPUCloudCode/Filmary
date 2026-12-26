-- Local database verification. Every fixture and role change is rolled back.
BEGIN;
CREATE TEMP TABLE shelf_fixture (owner_id uuid, peer_id uuid, movie_id uuid, work_id uuid, job_id uuid);
GRANT SELECT ON shelf_fixture TO taleshelf_worker;
DO $$
DECLARE owner_id uuid := gen_random_uuid(); peer_id uuid := gen_random_uuid(); job_id uuid := gen_random_uuid();
  movie_id uuid := gen_random_uuid(); second_id uuid := gen_random_uuid(); work_id uuid := gen_random_uuid(); bad text;
BEGIN
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (owner_id,'https://test.invalid',owner_id::text,'sh_'||substr(replace(owner_id::text,'-',''),1,18),'Shelf fixture',now()),
    (peer_id,'https://test.invalid',peer_id::text,'sh_'||substr(replace(peer_id::text,'-',''),1,18),'Shelf peer',now());
  INSERT INTO "Media" (id,type,title,"originalTitle",language,region) VALUES
    (movie_id,'MOVIE','Shelf SQL film','Shelf SQL film','de-DE','DE'),
    (second_id,'MOVIE','Shelf SQL second','Shelf SQL second','de-DE','DE');
  INSERT INTO "BookWork" (id,title,authors,subjects) VALUES (work_id,'Shelf SQL book',ARRAY['Fixture author'],ARRAY[]::text[]);
  INSERT INTO "ShelfItem" (id,"userId",board,place,"mediaId",note) VALUES
    (gen_random_uuid(),owner_id,'MOVIE',0,movie_id,'Own reason'),
    (gen_random_uuid(),peer_id,'MOVIE',0,movie_id,'Foreign reason');
  INSERT INTO "ShelfItem" (id,"userId",board,place,"workId") VALUES (gen_random_uuid(),owner_id,'BOOK',0,work_id);

  -- A taken place, a title twice, a fifth place, the wrong kind of title and an endless note.
  FOREACH bad IN ARRAY ARRAY[
    format('(gen_random_uuid(),%L,''MOVIE'',0,%L,NULL,'''')',owner_id,second_id),
    format('(gen_random_uuid(),%L,''MOVIE'',1,%L,NULL,'''')',owner_id,movie_id),
    format('(gen_random_uuid(),%L,''MOVIE'',4,%L,NULL,'''')',owner_id,second_id),
    format('(gen_random_uuid(),%L,''GAME'',1,%L,NULL,'''')',owner_id,second_id),
    format('(gen_random_uuid(),%L,''BOOK'',1,%L,NULL,'''')',owner_id,second_id),
    format('(gen_random_uuid(),%L,''TV'',1,NULL,%L,'''')',owner_id,work_id),
    format('(gen_random_uuid(),%L,''MOVIE'',1,NULL,NULL,'''')',owner_id),
    format('(gen_random_uuid(),%L,''MOVIE'',1,%L,NULL,repeat(''x'',301))',owner_id,second_id)]
  LOOP
    BEGIN
      EXECUTE 'INSERT INTO "ShelfItem" (id,"userId",board,place,"mediaId","workId",note) VALUES ' || bad;
      RAISE EXCEPTION USING ERRCODE = 'ZZ001', MESSAGE = 'Invalid place accepted: ' || bad;
    EXCEPTION WHEN unique_violation OR check_violation OR string_data_right_truncation THEN NULL;
    END;
  END LOOP;
  INSERT INTO "DataTransfer" (id,"userId",kind,filename,fingerprint,"expiresAt","updatedAt")
    VALUES (job_id,owner_id,'EXPORT','shelf-fixture.zip',job_id::text,now()+interval '1 minute',now());
  INSERT INTO shelf_fixture VALUES (owner_id,peer_id,movie_id,work_id,job_id);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE result jsonb; fixture record;
BEGIN
  IF has_table_privilege(current_user, '"ShelfItem"', 'SELECT') THEN
    RAISE EXCEPTION 'Worker can read shelves';
  END IF;
  SELECT * INTO STRICT fixture FROM shelf_fixture;
  result := taleshelf_transfer_export(fixture.job_id);
  IF jsonb_array_length(result->'ShelfItem') <> 2 THEN RAISE EXCEPTION 'Incorrect shelf scope'; END IF;
  IF NOT result->'ShelfItem' @> '[{"title":"Shelf SQL film","note":"Own reason"},{"title":"Shelf SQL book"}]' THEN
    RAISE EXCEPTION 'Titles or notes of the shelf missing';
  END IF;
  IF result::text LIKE '%Foreign reason%' THEN RAISE EXCEPTION 'Foreign note leaked'; END IF;
  IF NOT result->'Media' @> jsonb_build_array(jsonb_build_object('id', fixture.movie_id)) THEN
    RAISE EXCEPTION 'Titles of the shelf missing';
  END IF;
END $$;
RESET ROLE;
DO $$
DECLARE fixture record;
BEGIN
  SELECT * INTO STRICT fixture FROM shelf_fixture;
  DELETE FROM "User" WHERE id = fixture.owner_id;
  ASSERT NOT EXISTS (SELECT FROM "ShelfItem" WHERE "userId" = fixture.owner_id), 'Shelf retained';
  ASSERT EXISTS (SELECT FROM "ShelfItem" WHERE "userId" = fixture.peer_id), 'Foreign shelf deleted';
  DELETE FROM "Media" WHERE id = fixture.movie_id;
  ASSERT NOT EXISTS (SELECT FROM "ShelfItem" WHERE "userId" = fixture.peer_id), 'Deleted title left on a shelf';
END $$;
ROLLBACK;
