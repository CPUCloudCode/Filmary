-- Local database verification. Every fixture and role change is rolled back.
BEGIN;
CREATE TEMP TABLE community_before AS SELECT * FROM "SiteCommunitySignal";
CREATE TEMP TABLE community_day_before AS SELECT * FROM "SiteCommunityDailySignal";
DO $$
DECLARE owner_id uuid := gen_random_uuid(); media_id uuid := gen_random_uuid();
  community_id uuid := gen_random_uuid(); thread_id uuid := gen_random_uuid(); post_id uuid := gen_random_uuid();
  circle_id uuid := gen_random_uuid(); texts jsonb; steps jsonb; old record; new record; today record; today_key text := to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD');
BEGIN
  INSERT INTO "User" (id,issuer,subject,username,"displayName","updatedAt") VALUES
    (owner_id,'https://test.invalid',owner_id::text,'sc_'||substr(replace(owner_id::text,'-',''),1,18),'Totals fixture',now());
  INSERT INTO "Media" (id,type,title,"originalTitle",language,region) VALUES
    (media_id,'MOVIE','Totals SQL film','Totals SQL film','de-DE','DE');
  texts := '{"en":{"title":"Totals fixture","description":"","sourceUrl":null}}';
  steps := jsonb_build_array(
    jsonb_build_object('kind','movie','mediaId',media_id,'optional',false,'notes','{}'::jsonb));
  INSERT INTO "Community" (id,slug,name,"creatorId","memberCount","updatedAt") VALUES
    (community_id,'sc_'||substr(replace(community_id::text,'-',''),1,12),'Totals fixture',owner_id,1,now());
  INSERT INTO "CommunityPost" (id,"communityId","authorId",title,"deletedAt","removedAt","createdAt") VALUES
    (thread_id,community_id,owner_id,'Thread of a list',NULL,NULL,now()),
    (post_id,community_id,owner_id,'Written post',NULL,NULL,now()),
    (gen_random_uuid(),community_id,owner_id,'Old post',NULL,NULL,now()-interval '40 days'),
    (gen_random_uuid(),community_id,owner_id,'Withdrawn post',now(),NULL,now()),
    (gen_random_uuid(),community_id,owner_id,'Removed post',NULL,now(),now());
  INSERT INTO "CommunityPoll" ("postId") VALUES (post_id);
  INSERT INTO "CommunityComment" ("id","postId","authorId",body,"deletedAt") VALUES
    (gen_random_uuid(),post_id,owner_id,'Visible',NULL),
    (gen_random_uuid(),post_id,owner_id,'Withdrawn',now());
  INSERT INTO "PublicList" (id,kind,language,texts,status,"authorId","postId") VALUES
    (gen_random_uuid(),'COMMUNITY','en',texts,'PUBLISHED',owner_id,thread_id),
    (gen_random_uuid(),'OFFICIAL','en',texts,'PUBLISHED',NULL,NULL),
    (gen_random_uuid(),'COMMUNITY','en',texts,'ARCHIVED',owner_id,NULL);
  -- Proposals are not public.
  INSERT INTO "ViewingRoute" (id,"goalId","authorId",language,texts,steps,status,version,"publishedAt") VALUES
    (gen_random_uuid(),media_id,owner_id,'en',texts,steps,'APPROVED',2,now()),
    (gen_random_uuid(),media_id,owner_id,'en',texts,steps,'PENDING',1,NULL);
  INSERT INTO "WatchParty" (id,"hostId","mediaId",kind,"cancelledAt","updatedAt") VALUES
    (gen_random_uuid(),owner_id,media_id,'HOME',NULL,now()),
    (gen_random_uuid(),owner_id,media_id,'CINEMA',NULL,now()),
    (gen_random_uuid(),owner_id,media_id,'HOME',now(),now());
  INSERT INTO "WatchCircle" (id,name,"updatedAt") VALUES (circle_id,'Totals fixture',now());
  INSERT INTO "WatchCircleMember" ("circleId","userId",role,"joinedAt") VALUES (circle_id,owner_id,'OWNER',now());
  INSERT INTO "Review" (id,"authorId","mediaId",title,body,published,"publishedAt","updatedAt") VALUES
    (gen_random_uuid(),owner_id,media_id,'Totals fixture',repeat('A published review. ',20),true,now(),now());

  SELECT * INTO old FROM community_before;
  SELECT * INTO new FROM "SiteCommunitySignal";
  ASSERT new.lists - old.lists = 2, 'Wrong lists';
  ASSERT new."officialLists" - old."officialLists" = 1, 'Wrong official lists';
  ASSERT new.routes - old.routes = 1, 'Wrong routes';
  ASSERT new."routeSteps" - old."routeSteps" = 1, 'Wrong route steps';
  ASSERT new.communities - old.communities = 1, 'Wrong communities';
  ASSERT new.posts - old.posts = 2, 'Wrong posts';
  ASSERT new.polls - old.polls = 1, 'Wrong polls';
  ASSERT new.comments - old.comments = 1, 'Wrong comments';
  ASSERT new.parties - old.parties = 2 AND new."cinemaParties" - old."cinemaParties" = 1, 'Wrong watch nights';
  ASSERT new.circles - old.circles = 1 AND new."circleMembers" - old."circleMembers" = 1, 'Wrong circles';
  ASSERT new.reviews - old.reviews = 1 AND new."bookReviews" = old."bookReviews", 'Wrong reviews';
  -- The day only knows what was added on it: one of the two posts is older.
  SELECT n.lists - coalesce(o.lists,0) AS lists, n.routes - coalesce(o.routes,0) AS routes,
    n.posts - coalesce(o.posts,0) AS posts, n.comments - coalesce(o.comments,0) AS comments,
    n.parties - coalesce(o.parties,0) AS parties, n.reviews - coalesce(o.reviews,0) AS reviews INTO today
  FROM "SiteCommunityDailySignal" n LEFT JOIN community_day_before o USING (day) WHERE n.day = today_key;
  ASSERT today.lists = 2 AND today.routes = 1 AND today.posts = 1 AND today.comments = 1
    AND today.parties = 2 AND today.reviews = 1, 'Wrong numbers of the day';
END $$;
-- The worker reads the totals, never the tables behind them.
SET LOCAL ROLE taleshelf_worker;
DO $$
BEGIN
  PERFORM * FROM "SiteCommunitySignal";
  PERFORM * FROM "SiteCommunityDailySignal";
  BEGIN
    PERFORM 1 FROM "WatchCircle";
    RAISE EXCEPTION 'The worker can read watch circles';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
ROLLBACK;
