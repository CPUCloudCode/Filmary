-- Limit the mail worker to an authorization decision for the queued thread.
CREATE FUNCTION taleshelf_community_notice_allowed(recipient_id uuid, post_id uuid, comment_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public."CommunityPost" p
    JOIN public."Community" c ON c.id = p."communityId"
    WHERE p.id = post_id AND p."deletedAt" IS NULL AND p."removedAt" IS NULL
      AND (
        c.access = 'OPEN'
        OR EXISTS (
          SELECT 1 FROM public."CommunityMember" m
          WHERE m."communityId" = c.id AND m."userId" = recipient_id
        )
      )
      AND (
        comment_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public."CommunityComment" reply
          WHERE reply.id = comment_id AND reply."postId" = p.id
            AND reply."deletedAt" IS NULL AND reply."removedAt" IS NULL
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION taleshelf_community_notice_allowed(uuid, uuid, uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_community_notice_allowed(uuid, uuid, uuid) TO taleshelf_worker;

-- Published uploads belong to the catalog. Unpublished uploads belong to their author.
DELETE FROM "BookCoverUpload" WHERE "uploaderId" IS NULL AND NOT published;
CREATE FUNCTION taleshelf_remove_unpublished_book_covers() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public."BookCoverUpload" WHERE "uploaderId" = OLD.id AND NOT published;
  RETURN OLD;
END;
$$;
CREATE TRIGGER remove_unpublished_book_covers
BEFORE DELETE ON "User" FOR EACH ROW EXECUTE FUNCTION taleshelf_remove_unpublished_book_covers();

ALTER TABLE "HardcoverConnection" ADD COLUMN "generation" UUID NOT NULL DEFAULT gen_random_uuid();
