-- Account purges remove the author's text while preserving other people's replies.
ALTER TABLE "ReviewComment" DROP CONSTRAINT "ReviewComment_authorId_fkey";
ALTER TABLE "ReviewComment" ALTER COLUMN "authorId" DROP NOT NULL;
ALTER TABLE "ReviewComment" ADD CONSTRAINT "ReviewComment_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE FUNCTION scrub_review_comment_author() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."authorId" IS NOT NULL AND NEW."authorId" IS NULL THEN
    NEW."body" := '';
    NEW."spoiler" := false;
    NEW."deletedAt" := COALESCE(NEW."deletedAt", CURRENT_TIMESTAMP);
    UPDATE "ReviewReport" SET "status" = 'DISMISSED', "resolvedAt" = CURRENT_TIMESTAMP
      WHERE "commentId" = NEW.id AND "status" = 'OPEN';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scrub_review_comment_author BEFORE UPDATE OF "authorId" ON "ReviewComment"
  FOR EACH ROW EXECUTE FUNCTION scrub_review_comment_author();
