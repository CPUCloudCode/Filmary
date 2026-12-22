-- First steps after signing up. "onboardedAt" stays NULL until the member finishes or skips the
-- setup; "interests" holds the media kinds and genres they chose (see contracts: interestsInput).
ALTER TABLE "User"
  ADD COLUMN "onboardedAt" TIMESTAMPTZ(3),
  ADD COLUMN "interests" JSONB NOT NULL DEFAULT '{}';

-- Accounts from before this release are already set up and are never asked.
UPDATE "User" SET "onboardedAt" = now();

-- "User" uses column-level grants since 202612090002_staff_authority: both columns are saved
-- through /me by the member.
GRANT INSERT ("onboardedAt", "interests"), UPDATE ("onboardedAt", "interests")
  ON public."User" TO taleshelf_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_support') THEN
    GRANT INSERT ("onboardedAt", "interests") ON public."User" TO taleshelf_support;
  END IF;
END $$;
