-- Align existing linked tickets with the current proposal and its current review revision.
WITH proposal_status AS (
  SELECT c."id",
    CASE c."status"
      WHEN 'PENDING' THEN CASE WHEN EXISTS (
        SELECT 1 FROM "BookContributionReview" r
        WHERE r."contributionId" = c."id" AND r."revision" = c."revision"
          AND (r."reviewerId" <> c."authorId" OR r."admin")
      ) THEN 'IN_PROGRESS' ELSE 'OPEN' END
      WHEN 'CHANGES_REQUESTED' THEN 'WAITING'
      WHEN 'APPROVED' THEN 'RESOLVED'
      WHEN 'REJECTED' THEN 'CLOSED'
      WHEN 'WITHDRAWN' THEN 'CLOSED'
    END AS status
  FROM "BookContribution" c
  WHERE c."status" <> 'DRAFT'
)
UPDATE "SupportTicket" t SET "status" = p.status, "version" = t."version" + 1
FROM proposal_status p
WHERE t."sourceKey" = 'book-proposal:' || p."id"
  AND p.status IS NOT NULL AND t."status" <> p.status;
