-- Source data has priority; approved community values fill gaps unless a moderator locked them.
-- Corrections approved before this change were meant to win, so they stay locked.
ALTER TABLE "BookWork"
  ADD COLUMN "translations" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "lockedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD CONSTRAINT "BookWork_translations_check" CHECK (jsonb_typeof("translations") = 'object');
ALTER TABLE "BookEdition" ADD COLUMN "lockedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "BookContribution" ADD COLUMN "override" BOOLEAN NOT NULL DEFAULT false;

UPDATE "BookWork" w SET "lockedFields" = ARRAY(SELECT jsonb_object_keys(w."localFields"))
WHERE w."localFields" <> '{}'::jsonb
  AND EXISTS (SELECT 1 FROM "BookContribution" c WHERE c."workId" = w.id AND c.kind = 'EDIT_WORK' AND c.status = 'APPROVED');
UPDATE "BookEdition" e SET "lockedFields" = ARRAY(SELECT jsonb_object_keys(e."localFields"))
WHERE e."localFields" <> '{}'::jsonb
  AND EXISTS (SELECT 1 FROM "BookContribution" c WHERE c."editionId" = e.id AND c.kind = 'EDIT_EDITION' AND c.status = 'APPROVED');
