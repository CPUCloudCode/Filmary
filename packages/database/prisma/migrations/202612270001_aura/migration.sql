-- Aura: per-member counts of public contributions and of the resonance from other members.
-- Every input is something anyone who may open the profile can see: public titles and lists only
-- while the matching profile section is public, reviews like the review ranking, forum content
-- only in open channels. Points and levels are computed from these counts in the application
-- (`auraBreakdown` in the contracts), so the profile and the nightly ranking use one formula.
-- Correlated subqueries keep a single-member lookup (profile) on the owner indexes.

CREATE INDEX IF NOT EXISTS "ReviewComment_authorId_idx" ON "ReviewComment" ("authorId");

CREATE OR REPLACE VIEW "UserAuraSignal" AS
WITH members AS (
  SELECT
    u."id",
    coalesce(u."privacy"->>'library', 'PRIVATE') = 'PUBLIC' AS library_public,
    coalesce(u."privacy"->>'lists', 'PRIVATE') = 'PUBLIC' AS lists_public,
    coalesce(u."privacy"->>'activity', 'PRIVATE') = 'PUBLIC' AS activity_public,
    coalesce(u."privacy"->>'social', 'PRIVATE') = 'PUBLIC' AS social_public
  FROM "User" u
)
SELECT
  m."id" AS "userId",
  (
    CASE WHEN m.library_public THEN
      (
        SELECT count(*)
        FROM "Review" r
        WHERE r."authorId" = m."id"
          AND r."published" = true
          AND r."hiddenAt" IS NULL
          AND r."visibility" = 'PUBLIC'
          AND NOT EXISTS (
            SELECT 1 FROM "UserMediaEntry" e
            WHERE e."userId" = r."authorId" AND e."mediaId" = r."mediaId" AND e."visibility" <> 'PUBLIC'
          )
      ) + (
        SELECT count(*)
        FROM "BookReview" r
        WHERE r."authorId" = m."id"
          AND r."published" = true
          AND r."hiddenAt" IS NULL
          AND r."visibility" = 'PUBLIC'
          AND NOT EXISTS (
            SELECT 1 FROM "BookEntry" e
            WHERE e."userId" = r."authorId" AND e."workId" = r."workId" AND e."visibility" <> 'PUBLIC'
          )
      )
    ELSE 0 END
  )::int AS "reviews",
  (
    SELECT count(*)
    FROM "CommunityPost" p
    JOIN "Community" c ON c."id" = p."communityId"
    WHERE p."authorId" = m."id" AND p."deletedAt" IS NULL AND p."removedAt" IS NULL AND c."access" = 'OPEN'
  )::int AS "posts",
  (
    (
      SELECT count(*)
      FROM "CommunityComment" cc
      JOIN "CommunityPost" p ON p."id" = cc."postId"
      JOIN "Community" c ON c."id" = p."communityId"
      WHERE cc."authorId" = m."id"
        AND cc."deletedAt" IS NULL AND cc."removedAt" IS NULL
        AND p."deletedAt" IS NULL AND p."removedAt" IS NULL
        AND c."access" = 'OPEN'
    ) + (
      SELECT count(*)
      FROM "ReviewComment" rc
      JOIN "Review" r ON r."id" = rc."reviewId"
      JOIN "User" ra ON ra."id" = r."authorId"
      WHERE rc."authorId" = m."id"
        AND rc."deletedAt" IS NULL AND rc."hiddenAt" IS NULL
        AND r."published" = true AND r."hiddenAt" IS NULL AND r."visibility" = 'PUBLIC'
        AND ra."visibility" = 'PUBLIC'
    )
  )::int AS "comments",
  (
    CASE WHEN m.library_public THEN
      (
        SELECT count(*) FROM "UserMediaEntry" e
        WHERE e."userId" = m."id" AND e."visibility" = 'PUBLIC' AND e."rating" IS NOT NULL
      ) + (
        SELECT count(*) FROM "BookEntry" e
        WHERE e."userId" = m."id" AND e."visibility" = 'PUBLIC' AND e."rating" IS NOT NULL
      )
    ELSE 0 END
  )::int AS "ratings",
  (
    CASE WHEN m.lists_public THEN
      (SELECT count(*) FROM "CustomList" l WHERE l."userId" = m."id" AND l."visibility" = 'PUBLIC')
      + (SELECT count(*) FROM "BookList" l WHERE l."ownerId" = m."id" AND l."visibility" = 'PUBLIC')
    ELSE 0 END
  )::int AS "lists",
  (
    SELECT count(*) FROM "BookContribution" bc
    WHERE bc."authorId" = m."id" AND bc."status" = 'APPROVED'
  )::int AS "contributions",
  (
    CASE WHEN m.library_public THEN (
      SELECT count(*)
      FROM "ReviewLike" l
      JOIN "Review" r ON r."id" = l."reviewId"
      WHERE r."authorId" = m."id"
        AND l."userId" <> m."id"
        AND r."published" = true
        AND r."hiddenAt" IS NULL
        AND r."visibility" = 'PUBLIC'
        AND NOT EXISTS (
          SELECT 1 FROM "UserMediaEntry" e
          WHERE e."userId" = r."authorId" AND e."mediaId" = r."mediaId" AND e."visibility" <> 'PUBLIC'
        )
    ) ELSE 0 END
  )::int AS "reviewLikes",
  (
    (
      SELECT count(*)
      FROM "CommunityPostVote" v
      JOIN "CommunityPost" p ON p."id" = v."postId"
      JOIN "Community" c ON c."id" = p."communityId"
      WHERE p."authorId" = m."id" AND v."userId" <> m."id" AND v."value" = 1
        AND p."deletedAt" IS NULL AND p."removedAt" IS NULL AND c."access" = 'OPEN'
    ) + (
      SELECT count(*)
      FROM "CommunityCommentVote" v
      JOIN "CommunityComment" cc ON cc."id" = v."commentId"
      JOIN "CommunityPost" p ON p."id" = cc."postId"
      JOIN "Community" c ON c."id" = p."communityId"
      WHERE cc."authorId" = m."id" AND v."userId" <> m."id" AND v."value" = 1
        AND cc."deletedAt" IS NULL AND cc."removedAt" IS NULL
        AND p."deletedAt" IS NULL AND p."removedAt" IS NULL
        AND c."access" = 'OPEN'
    )
  )::int AS "upvotes",
  (
    SELECT count(*)
    FROM "ReviewCommentVote" v
    JOIN "ReviewComment" rc ON rc."id" = v."commentId"
    JOIN "Review" r ON r."id" = rc."reviewId"
    JOIN "User" ra ON ra."id" = r."authorId"
    WHERE rc."authorId" = m."id" AND v."userId" <> m."id"
      AND rc."deletedAt" IS NULL AND rc."hiddenAt" IS NULL
      AND r."published" = true AND r."hiddenAt" IS NULL AND r."visibility" = 'PUBLIC'
      AND ra."visibility" = 'PUBLIC'
  )::int AS "commentVotes",
  (
    CASE WHEN m.activity_public THEN (
      SELECT count(*) FROM "ActivityReaction" a
      WHERE a."ownerId" = m."id" AND a."userId" <> m."id"
    ) ELSE 0 END
  )::int AS "reactions",
  (
    CASE WHEN m.social_public THEN (
      SELECT count(*) FROM "Follow" f WHERE f."followingId" = m."id"
    ) ELSE 0 END
  )::int AS "followers"
FROM members m;

ALTER TABLE "UserRanking" ADD COLUMN "auraPoints" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "UserRanking" ADD COLUMN "auraRank" INTEGER;
CREATE INDEX "UserRanking_auraRank_auraPoints_idx" ON "UserRanking" ("auraRank", "auraPoints" DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT ON "UserAuraSignal" TO taleshelf_worker;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_app') THEN
    GRANT SELECT ON "UserAuraSignal" TO taleshelf_app;
  END IF;
END
$$;
