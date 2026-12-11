-- "Based on" proposals (MEDIA_SOURCE) are about a film or series instead of a book.
ALTER TABLE "BookContribution" DROP CONSTRAINT "BookContribution_values_check";
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_values_check" CHECK (
  kind IN ('CREATE','EDIT_WORK','EDIT_EDITION','ADD_EDITION','EDIT_BOOK','EDIT_AUTHOR','RESTORE','MEDIA_SOURCE')
  AND "schemaVersion" = 1
  AND status IN ('DRAFT','PENDING','CHANGES_REQUESTED','APPROVED','REJECTED','WITHDRAWN')
  AND jsonb_typeof(payload) = 'object'
  AND ("appliedPayload" IS NULL OR jsonb_typeof("appliedPayload") = 'object')
  AND ("snapshot" IS NULL OR jsonb_typeof("snapshot") = 'object')
  AND revision > 0
  AND (kind IN ('CREATE','EDIT_AUTHOR','RESTORE','MEDIA_SOURCE') OR "workId" IS NOT NULL)
  AND (kind <> 'EDIT_EDITION' OR "editionId" IS NOT NULL)
  AND (kind <> 'EDIT_AUTHOR' OR "bookAuthorId" IS NOT NULL)
  AND (kind <> 'MEDIA_SOURCE' OR "mediaId" IS NOT NULL)
  AND (kind <> 'RESTORE' OR "targetId" IS NOT NULL OR status <> 'PENDING')
  AND (status IN ('DRAFT','PENDING','CHANGES_REQUESTED') OR "resolvedAt" IS NOT NULL)
  AND (status = 'DRAFT' OR "submittedAt" IS NOT NULL));
