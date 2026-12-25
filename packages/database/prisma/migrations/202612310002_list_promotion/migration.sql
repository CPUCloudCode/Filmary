-- Authors ask for their own published list to become an official one. The proposal is about an
-- official list, but changes a list that still belongs to a member; `promotion` keeps that apart
-- after the approval, too. It remembers the own list, so that one can lead to the official list.
ALTER TABLE "PublicListProposal" ADD COLUMN "promotion" BOOLEAN NOT NULL DEFAULT false,
  DROP CONSTRAINT "PublicListProposal_values_check",
  ADD CONSTRAINT "PublicListProposal_values_check" CHECK (
    "kind" IN ('COMMUNITY','OFFICIAL')
    AND "status" IN ('PENDING','CHANGES_REQUESTED','APPROVED','REJECTED','WITHDRAWN')
    AND "revision" > 0
    AND jsonb_typeof("items") = 'array' AND jsonb_array_length("items") BETWEEN 2 AND 500
    AND ("status" <> 'APPROVED' OR "listId" IS NOT NULL)
    AND ("kind" = 'COMMUNITY' OR "promotion" OR ("customListId" IS NULL AND "bookListId" IS NULL))
    AND (NOT "promotion" OR ("kind" = 'OFFICIAL' AND "listId" IS NOT NULL AND "baseVersion" IS NOT NULL))
    AND num_nonnulls("customListId", "bookListId") <= 1);
