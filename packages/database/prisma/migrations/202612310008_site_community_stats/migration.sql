-- What members build together, for "Taleshelf in numbers": lists, viewing routes, reviews,
-- communities, watch nights and circles. One row of anonymous totals, no names and no ids; the
-- worker still has no access to the tables behind it.
CREATE VIEW "SiteCommunitySignal" AS
WITH since AS (SELECT now() - interval '30 days' AS start),
lists AS (
  SELECT count(*) AS total,
    count(*) FILTER (WHERE "publishedAt" > since.start) AS recent,
    count(*) FILTER (WHERE "kind" = 'OFFICIAL') AS official
  FROM "PublicList", since
  WHERE "status" = 'PUBLISHED'
),
-- A new version replaces the old one (SUPERSEDED); only the first counts as a new route.
routes AS (
  SELECT count(*) AS total,
    count(*) FILTER (WHERE "publishedAt" > since.start AND "version" = 1) AS recent,
    coalesce(sum(jsonb_array_length("steps")), 0) AS steps
  FROM "ViewingRoute", since
  WHERE "status" = 'APPROVED'
),
screen_reviews AS (
  SELECT count(*) AS total, count(*) FILTER (WHERE "publishedAt" > since.start) AS recent
  FROM "Review", since
  WHERE "published" AND "hiddenAt" IS NULL
),
book_reviews AS (
  SELECT count(*) AS total, count(*) FILTER (WHERE "publishedAt" > since.start) AS recent
  FROM "BookReview", since
  WHERE "published" AND "hiddenAt" IS NULL
),
communities AS (
  SELECT count(*) AS total,
    count(*) FILTER (WHERE "createdAt" > since.start) AS recent,
    coalesce(sum("memberCount"), 0) AS members
  FROM "Community", since
),
-- Without the threads every published list opens by itself.
posts AS (
  SELECT count(*) AS total,
    count(*) FILTER (WHERE p."createdAt" > since.start) AS recent,
    count(poll."postId") AS polls
  FROM "CommunityPost" p
  CROSS JOIN since
  LEFT JOIN "CommunityPoll" poll ON poll."postId" = p."id"
  WHERE p."deletedAt" IS NULL AND p."removedAt" IS NULL
    AND NOT EXISTS (SELECT 1 FROM "PublicList" l WHERE l."postId" = p."id")
),
post_comments AS (
  SELECT count(*) AS total, count(*) FILTER (WHERE "createdAt" > since.start) AS recent
  FROM "CommunityComment", since
  WHERE "deletedAt" IS NULL AND "removedAt" IS NULL
),
review_comments AS (
  SELECT count(*) AS total, count(*) FILTER (WHERE "createdAt" > since.start) AS recent
  FROM "ReviewComment", since
  WHERE "deletedAt" IS NULL AND "hiddenAt" IS NULL
),
parties AS (
  SELECT count(*) AS total,
    count(*) FILTER (WHERE "createdAt" > since.start) AS recent,
    count(*) FILTER (WHERE "kind" = 'CINEMA') AS cinema
  FROM "WatchParty", since
  WHERE "cancelledAt" IS NULL
),
circles AS (
  SELECT count(*) AS total, count(*) FILTER (WHERE "createdAt" > since.start) AS recent
  FROM "WatchCircle", since
),
circle_members AS (
  SELECT count(*) AS total FROM "WatchCircleMember" WHERE "joinedAt" IS NOT NULL
)
SELECT
  lists.total::int AS "lists",
  lists.recent::int AS "lists30d",
  lists.official::int AS "officialLists",
  routes.total::int AS "routes",
  routes.recent::int AS "routes30d",
  routes.steps::int AS "routeSteps",
  (screen_reviews.total + book_reviews.total)::int AS "reviews",
  (screen_reviews.recent + book_reviews.recent)::int AS "reviews30d",
  book_reviews.total::int AS "bookReviews",
  communities.total::int AS "communities",
  communities.recent::int AS "communities30d",
  communities.members::int AS "communityMembers",
  posts.total::int AS "posts",
  posts.recent::int AS "posts30d",
  posts.polls::int AS "polls",
  (post_comments.total + review_comments.total)::int AS "comments",
  (post_comments.recent + review_comments.recent)::int AS "comments30d",
  review_comments.total::int AS "reviewComments",
  parties.total::int AS "parties",
  parties.recent::int AS "parties30d",
  parties.cinema::int AS "cinemaParties",
  circles.total::int AS "circles",
  circles.recent::int AS "circles30d",
  circle_members.total::int AS "circleMembers"
FROM lists, routes, screen_reviews, book_reviews, communities, posts, post_comments,
  review_comments, parties, circles, circle_members;

-- Empty until the next run; the API fills a snapshot without these numbers on the first read.
ALTER TABLE "SiteStatsSnapshot" ADD COLUMN "community" JSONB NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "SiteCommunitySignal" TO taleshelf_worker;
  END IF;
END
$$;
