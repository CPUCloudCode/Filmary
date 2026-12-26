-- Local database verification. Every fixture and role change is rolled back.
-- A plan ends when its title is finished, dropped or taken off every list.
BEGIN;
CREATE TEMP TABLE plan_fixture (owner_id uuid, film uuid, dated uuid, dropped uuid, ended uuid, running uuid);
GRANT SELECT ON plan_fixture TO taleshelf_app;
DO $$
DECLARE f plan_fixture; title uuid;
BEGIN
  f := ROW(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
  INSERT INTO plan_fixture VALUES (f.*);
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (f.owner_id,'https://test.invalid',f.owner_id::text,'fp_'||substr(replace(f.owner_id::text,'-',''),1,18),'Plan fixture',now());
  INSERT INTO "Media" (id,type,title,"originalTitle",language,region,"productionStatus") VALUES
    (f.film,'MOVIE','Plan SQL film','Plan SQL film','de-DE','DE','Released'),
    (f.dated,'MOVIE','Plan SQL dated','Plan SQL dated','de-DE','DE','Released'),
    (f.dropped,'MOVIE','Plan SQL dropped','Plan SQL dropped','de-DE','DE',NULL),
    (f.ended,'TV','Plan SQL ended','Plan SQL ended','de-DE','DE','Ended'),
    (f.running,'TV','Plan SQL running','Plan SQL running','de-DE','DE','Returning Series');
  FOREACH title IN ARRAY ARRAY[f.film,f.dated,f.dropped,f.ended,f.running] LOOP
    INSERT INTO "UserMediaEntry" (id,"userId","mediaId",status,priority,"plannedAt","snoozedUntil","bingeWait","updatedAt")
      VALUES (gen_random_uuid(),f.owner_id,title,'PLANNING',2,now()-interval '1 day',current_date+5,true,now());
  END LOOP;
END $$;
SET LOCAL ROLE taleshelf_app;
DO $$
DECLARE f plan_fixture; e "UserMediaEntry"; title uuid;
BEGIN
  SELECT * INTO STRICT f FROM plan_fixture;
  -- Open statuses and other changes keep the plan.
  UPDATE "UserMediaEntry" SET status='WATCHING', rating=80 WHERE "userId"=f.owner_id;
  IF (SELECT count(*) FROM "UserMediaEntry" WHERE "userId"=f.owner_id AND priority=2
    AND "plannedAt" IS NOT NULL AND "snoozedUntil" IS NOT NULL AND "bingeWait") <> 5 THEN
    RAISE EXCEPTION 'An open title lost its plan';
  END IF;
  UPDATE "UserMediaEntry" SET status='COMPLETED' WHERE "userId"=f.owner_id AND "mediaId" IN (f.film,f.ended,f.running);
  UPDATE "UserMediaEntry" SET status='DROPPED' WHERE "userId"=f.owner_id AND "mediaId"=f.dropped;
  FOREACH title IN ARRAY ARRAY[f.film,f.ended,f.dropped] LOOP
    SELECT * INTO STRICT e FROM "UserMediaEntry" WHERE "userId"=f.owner_id AND "mediaId"=title;
    IF e.priority<>0 OR e."plannedAt" IS NOT NULL OR e."snoozedUntil" IS NOT NULL OR e."bingeWait" THEN
      RAISE EXCEPTION 'A finished title kept its plan';
    END IF;
  END LOOP;
  -- Caught up with a running series: priority and waiting go on with the next episode.
  SELECT * INTO STRICT e FROM "UserMediaEntry" WHERE "userId"=f.owner_id AND "mediaId"=f.running;
  IF e.priority<>2 OR NOT e."bingeWait" OR e."plannedAt" IS NOT NULL OR e."snoozedUntil" IS NOT NULL THEN
    RAISE EXCEPTION 'A caught-up series has the wrong plan';
  END IF;
  -- A date set together with the status, or afterwards for another viewing, stays.
  UPDATE "UserMediaEntry" SET status='COMPLETED', "plannedAt"=now()+interval '3 days'
    WHERE "userId"=f.owner_id AND "mediaId"=f.dated;
  UPDATE "UserMediaEntry" SET "plannedAt"=now()+interval '3 days', priority=1
    WHERE "userId"=f.owner_id AND "mediaId"=f.film;
  UPDATE "UserMediaEntry" SET status='COMPLETED', rating=90 WHERE "userId"=f.owner_id AND "mediaId"=f.film;
  IF (SELECT count(*) FROM "UserMediaEntry" WHERE "userId"=f.owner_id AND "mediaId" IN (f.dated,f.film)
    AND "plannedAt">now()) <> 2 THEN
    RAISE EXCEPTION 'A new plan for another viewing was lost';
  END IF;
END $$;
ROLLBACK;
