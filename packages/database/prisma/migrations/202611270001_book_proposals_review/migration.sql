-- 0.16: book edit page (EDIT_BOOK change sets), pull-request style reviews (2 moderators or
-- 1 admin, then publish), more work fields, Hardcover supporter badge, proposal notices.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'BOOK_PROPOSAL';

ALTER TABLE "BookWork"
  ADD COLUMN "originalTitle" VARCHAR(500),
  ADD COLUMN "originalLanguage" VARCHAR(3),
  ADD COLUMN "audience" VARCHAR(16),
  ADD COLUMN "contentWarnings" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "awards" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD CONSTRAINT "BookWork_details_check" CHECK (
    ("originalLanguage" IS NULL OR "originalLanguage" ~ '^[a-z]{3}$')
    AND ("audience" IS NULL OR "audience" IN ('CHILDREN','MIDDLE_GRADE','YOUNG_ADULT','ADULT'))
    AND cardinality("contentWarnings") <= 30 AND cardinality("awards") <= 30);

ALTER TABLE "HardcoverConnection" ADD COLUMN "supporter" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "BookContribution" DROP CONSTRAINT "BookContribution_values_check";
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_values_check" CHECK (
  kind IN ('CREATE','EDIT_WORK','EDIT_EDITION','ADD_EDITION','EDIT_BOOK') AND "schemaVersion" = 1
  AND status IN ('DRAFT','PENDING','CHANGES_REQUESTED','APPROVED','REJECTED','WITHDRAWN')
  AND jsonb_typeof(payload) = 'object'
  AND ("appliedPayload" IS NULL OR jsonb_typeof("appliedPayload") = 'object')
  AND revision > 0
  AND (kind = 'CREATE' OR "workId" IS NOT NULL)
  AND (kind <> 'EDIT_EDITION' OR "editionId" IS NOT NULL)
  AND (status IN ('DRAFT','PENDING','CHANGES_REQUESTED') OR "resolvedAt" IS NOT NULL)
  AND (status = 'DRAFT' OR "submittedAt" IS NOT NULL));

CREATE TABLE "BookContributionReview" (
  "id" UUID NOT NULL,
  "contributionId" UUID NOT NULL,
  "reviewerId" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "verdict" VARCHAR(16) NOT NULL,
  "comment" TEXT NOT NULL DEFAULT '',
  "admin" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookContributionReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookContributionReview_values_check" CHECK (
    "verdict" IN ('APPROVE','REQUEST_CHANGES','REJECT') AND "revision" > 0
    AND length("comment") <= 2000
    AND ("verdict" = 'APPROVE' OR length(trim("comment")) >= 5))
);
CREATE UNIQUE INDEX "BookContributionReview_contributionId_reviewerId_revision_key"
  ON "BookContributionReview"("contributionId", "reviewerId", "revision");
CREATE INDEX "BookContributionReview_contributionId_createdAt_idx"
  ON "BookContributionReview"("contributionId", "createdAt");
ALTER TABLE "BookContributionReview" ADD CONSTRAINT "BookContributionReview_contributionId_fkey" FOREIGN KEY ("contributionId") REFERENCES "BookContribution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookContributionReview" ADD CONSTRAINT "BookContributionReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Notification"
  ADD COLUMN "bookContributionId" UUID,
  ADD COLUMN "proposalEvent" VARCHAR(20);
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_bookContributionId_fkey" FOREIGN KEY ("bookContributionId") REFERENCES "BookContribution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Account export: reviews written as moderator.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_proposal_reviews;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; rows jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_proposal_reviews(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."createdAt"), '[]') INTO rows
    FROM public."BookContributionReview" r WHERE r."reviewerId" = owner_id;
  RETURN result || jsonb_build_object('BookContributionReview', rows);
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_proposal_reviews(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
