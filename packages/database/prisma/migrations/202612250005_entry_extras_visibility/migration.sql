-- Own criteria and notes stay private unless the owner shares them. NULL on an entry follows the
-- account default; an entry can never show them wider than the entry itself (checked in the API).
ALTER TABLE "User"
  ADD COLUMN "criteriaVisibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
  ADD COLUMN "notesVisibility" "Visibility" NOT NULL DEFAULT 'PRIVATE';

ALTER TABLE "UserMediaEntry"
  ADD COLUMN "criteriaVisibility" "Visibility",
  ADD COLUMN "notesVisibility" "Visibility";

ALTER TABLE "BookEntry"
  ADD COLUMN "criteriaVisibility" "Visibility",
  ADD COLUMN "notesVisibility" "Visibility";

-- "User" uses column-level grants since 202612090002_staff_authority: the defaults are saved
-- through PATCH /me/preferences.
GRANT INSERT ("criteriaVisibility", "notesVisibility"), UPDATE ("criteriaVisibility", "notesVisibility")
  ON public."User" TO taleshelf_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_support') THEN
    GRANT INSERT ("criteriaVisibility", "notesVisibility") ON public."User" TO taleshelf_support;
  END IF;
END $$;
