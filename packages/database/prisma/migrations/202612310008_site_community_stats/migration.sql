-- What members build together, for "Taleshelf in numbers": lists, viewing routes, reviews,
-- communities, watch nights and circles. Anonymous totals and counts per day, no names and no
-- ids; the worker still has no access to the tables behind them.

-- One row per thing that counts, with the moment it was added. Not granted to the worker.
CREATE VIEW "SiteCommunityItem" AS
SELECT 'lists' AS "kind", "publishedAt" AS "addedAt", "kind" = 'OFFICIAL' AS "part"
FROM "PublicList" WHERE "status" = 'PUBLISHED'
UNION ALL
SELECT 'routes', "publishedAt", false FROM "ViewingRoute" WHERE "status" = 'APPROVED'
UNION ALL
SELECT 'reviews', "publishedAt", false FROM "Review" WHERE "published" AND "hiddenAt" IS NULL
UNION ALL
SELECT 'reviews', "publishedAt", true FROM "BookReview" WHERE "published" AND "hiddenAt" IS NULL
UNION ALL
SELECT 'communities', "createdAt", false FROM "Community"
UNION ALL
-- Without the threads every published list opens by itself.
SELECT 'posts', p."createdAt",
  EXISTS (SELECT 1 FROM "CommunityPoll" poll WHERE poll."postId" = p."id")
FROM "CommunityPost" p
WHERE p."deletedAt" IS NULL AND p."removedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "PublicList" l WHERE l."postId" = p."id")
UNION ALL
SELECT 'comments', "createdAt", false FROM "CommunityComment"
WHERE "deletedAt" IS NULL AND "removedAt" IS NULL
UNION ALL
SELECT 'comments', "createdAt", true FROM "ReviewComment"
WHERE "deletedAt" IS NULL AND "hiddenAt" IS NULL
UNION ALL
SELECT 'parties', "createdAt", "kind" = 'CINEMA' FROM "WatchParty" WHERE "cancelledAt" IS NULL
UNION ALL
SELECT 'circles', "createdAt", false FROM "WatchCircle";

CREATE VIEW "SiteCommunitySignal" AS
SELECT
  count(*) FILTER (WHERE "kind" = 'lists')::int AS "lists",
  count(*) FILTER (WHERE "kind" = 'lists' AND "part")::int AS "officialLists",
  count(*) FILTER (WHERE "kind" = 'routes')::int AS "routes",
  (
    SELECT coalesce(sum(jsonb_array_length("steps")), 0)::int
    FROM "ViewingRoute" WHERE "status" = 'APPROVED'
  ) AS "routeSteps",
  count(*) FILTER (WHERE "kind" = 'reviews')::int AS "reviews",
  count(*) FILTER (WHERE "kind" = 'reviews' AND "part")::int AS "bookReviews",
  count(*) FILTER (WHERE "kind" = 'communities')::int AS "communities",
  (SELECT coalesce(sum("memberCount"), 0)::int FROM "Community") AS "communityMembers",
  count(*) FILTER (WHERE "kind" = 'posts')::int AS "posts",
  count(*) FILTER (WHERE "kind" = 'posts' AND "part")::int AS "polls",
  count(*) FILTER (WHERE "kind" = 'comments')::int AS "comments",
  count(*) FILTER (WHERE "kind" = 'comments' AND "part")::int AS "reviewComments",
  count(*) FILTER (WHERE "kind" = 'parties')::int AS "parties",
  count(*) FILTER (WHERE "kind" = 'parties' AND "part")::int AS "cinemaParties",
  count(*) FILTER (WHERE "kind" = 'circles')::int AS "circles",
  (
    SELECT count(*)::int FROM "WatchCircleMember" WHERE "joinedAt" IS NOT NULL
  ) AS "circleMembers"
FROM "SiteCommunityItem";

-- What was added per UTC day within the last 366 days; days without anything are left out.
CREATE VIEW "SiteCommunityDailySignal" AS
SELECT
  to_char("addedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "day",
  count(*) FILTER (WHERE "kind" = 'lists')::int AS "lists",
  count(*) FILTER (WHERE "kind" = 'routes')::int AS "routes",
  count(*) FILTER (WHERE "kind" = 'reviews')::int AS "reviews",
  count(*) FILTER (WHERE "kind" = 'communities')::int AS "communities",
  count(*) FILTER (WHERE "kind" = 'posts')::int AS "posts",
  count(*) FILTER (WHERE "kind" = 'comments')::int AS "comments",
  count(*) FILTER (WHERE "kind" = 'parties')::int AS "parties",
  count(*) FILTER (WHERE "kind" = 'circles')::int AS "circles"
FROM "SiteCommunityItem"
WHERE "addedAt" >= now() - interval '367 days'
GROUP BY 1
ORDER BY 1;

-- Empty until the next run; the API fills a snapshot without these numbers on the first read.
ALTER TABLE "SiteStatsSnapshot" ADD COLUMN "community" JSONB NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "SiteCommunitySignal", "SiteCommunityDailySignal" TO taleshelf_worker;
  END IF;
END
$$;
