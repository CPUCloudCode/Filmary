-- When an account is deleted, its community and review messages become tombstones: the text is
-- removed, the rows (and therefore the replies below them) stay. The foreign keys then detach the
-- author (ON DELETE SET NULL).
CREATE OR REPLACE FUNCTION taleshelf_user_message_tombstones() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Community" AS c SET "postCount" = GREATEST(0, c."postCount" - x.n)
  FROM (
    SELECT "communityId", count(*)::int AS n FROM "CommunityPost"
    WHERE "authorId" = OLD."id" AND "deletedAt" IS NULL AND "removedAt" IS NULL
    GROUP BY "communityId"
  ) AS x
  WHERE c."id" = x."communityId";
  DELETE FROM "CommunityReference"
  WHERE "postId" IN (SELECT "id" FROM "CommunityPost" WHERE "authorId" = OLD."id");
  UPDATE "CommunityPost" SET "deletedAt" = now(), "body" = '', "pinnedAt" = NULL
  WHERE "authorId" = OLD."id" AND "deletedAt" IS NULL;
  UPDATE "CommunityComment" SET "deletedAt" = now(), "body" = ''
  WHERE "authorId" = OLD."id" AND "deletedAt" IS NULL;
  UPDATE "ReviewComment" SET "deletedAt" = now(), "body" = '', "spoiler" = false
  WHERE "authorId" = OLD."id" AND "deletedAt" IS NULL;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS "User_message_tombstones" ON "User";
CREATE TRIGGER "User_message_tombstones" BEFORE DELETE ON "User"
FOR EACH ROW EXECUTE FUNCTION taleshelf_user_message_tombstones();

-- Messages of accounts deleted before this migration were only detached from their author.
UPDATE "Community" AS c SET "postCount" = GREATEST(0, c."postCount" - x.n)
FROM (
  SELECT "communityId", count(*)::int AS n FROM "CommunityPost"
  WHERE "authorId" IS NULL AND "deletedAt" IS NULL AND "removedAt" IS NULL
  GROUP BY "communityId"
) AS x
WHERE c."id" = x."communityId";
DELETE FROM "CommunityReference"
WHERE "postId" IN (SELECT "id" FROM "CommunityPost" WHERE "authorId" IS NULL AND "deletedAt" IS NULL);
UPDATE "CommunityPost" SET "deletedAt" = now(), "body" = '', "pinnedAt" = NULL
WHERE "authorId" IS NULL AND "deletedAt" IS NULL;
UPDATE "CommunityComment" SET "deletedAt" = now(), "body" = ''
WHERE "authorId" IS NULL AND "deletedAt" IS NULL;
UPDATE "ReviewComment" SET "deletedAt" = now(), "body" = '', "spoiler" = false
WHERE "authorId" IS NULL AND "deletedAt" IS NULL;
