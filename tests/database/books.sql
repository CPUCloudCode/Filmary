-- Local database verification. Every fixture and role change is rolled back.
BEGIN;
CREATE TEMP TABLE book_export_fixture (owner_id uuid, job_id uuid);
GRANT SELECT ON book_export_fixture TO taleshelf_worker;
DO $$
DECLARE owner_id uuid := gen_random_uuid(); peer_id uuid := gen_random_uuid();
  work_id uuid := gen_random_uuid(); edition_id uuid := gen_random_uuid(); job_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (owner_id,'https://test.invalid',owner_id::text,'bs_'||substr(replace(owner_id::text,'-',''),1,18),'Book export fixture',now()),
    (peer_id,'https://test.invalid',peer_id::text,'bs_'||substr(replace(peer_id::text,'-',''),1,18),'Book export peer',now());
  INSERT INTO "BookWork" (id,title,authors,subjects) VALUES (work_id,'Book SQL fixture',ARRAY['Fixture author'],ARRAY[]::text[]);
  INSERT INTO "BookEdition" (id,"workId",title,publishers) VALUES (edition_id,work_id,'Book SQL edition',ARRAY[]::text[]);
  INSERT INTO "BookEntry" ("userId","workId","editionId",notes) VALUES
    (owner_id,work_id,edition_id,'Own private book note'), (peer_id,work_id,edition_id,'Foreign private book note');
  INSERT INTO "DataTransfer" (id,"userId",kind,filename,fingerprint,"expiresAt","updatedAt")
    VALUES (job_id,owner_id,'EXPORT','books-fixture.zip',job_id::text,now()+interval '1 minute',now());
  INSERT INTO book_export_fixture VALUES (owner_id,job_id);
END $$;
SET LOCAL ROLE taleshelf_worker;
DO $$
DECLARE result jsonb; job_id uuid;
BEGIN
  IF has_table_privilege(current_user, '"BookEntry"', 'SELECT') OR
     has_table_privilege(current_user, '"BookReview"', 'SELECT') OR
     has_table_privilege(current_user, '"BookContribution"', 'SELECT') THEN
    RAISE EXCEPTION 'Worker can read personal book tables';
  END IF;
  SELECT f.job_id INTO STRICT job_id FROM book_export_fixture f;
  result := taleshelf_transfer_export(job_id);
  IF jsonb_array_length(result->'BookEntry') <> 1 THEN RAISE EXCEPTION 'Incorrect entry scope'; END IF;
  IF result->'BookEntry'->0->>'notes' <> 'Own private book note' THEN RAISE EXCEPTION 'Own notes missing'; END IF;
  IF result::text LIKE '%Foreign private book note%' THEN RAISE EXCEPTION 'Foreign notes leaked'; END IF;
  IF jsonb_array_length(result->'BookWork') <> 1 OR jsonb_array_length(result->'BookEdition') <> 1 THEN
    RAISE EXCEPTION 'Referenced metadata missing';
  END IF;
END $$;
RESET ROLE;
DO $$
DECLARE owner_id uuid; public_id uuid := gen_random_uuid(); private_id uuid := gen_random_uuid();
BEGIN
  SELECT f.owner_id INTO STRICT owner_id FROM book_export_fixture f;
  INSERT INTO "BookCoverUpload" (id,"uploaderId",mime,width,height,data,published)
  VALUES (public_id, owner_id, 'image/png', 256, 256, '\x0011', true),
    (private_id, owner_id, 'image/png', 256, 256, '\x0011', false);
  DELETE FROM "User" WHERE id = owner_id;
  ASSERT NOT EXISTS (SELECT FROM "BookCoverUpload" WHERE id = private_id), 'Private cover retained after account deletion';
  ASSERT EXISTS (SELECT FROM "BookCoverUpload" WHERE id = public_id AND "uploaderId" IS NULL), 'Published catalog cover deleted';
END $$;
ROLLBACK;
