-- Strict spoiler mode: hides cast, trailers and later seasons of own unfinished series.
ALTER TABLE "User" ADD COLUMN "strictSpoilers" boolean NOT NULL DEFAULT false;
-- "User" uses column-level grants since 202612090002_staff_authority.
GRANT INSERT ("strictSpoilers"), UPDATE ("strictSpoilers") ON public."User" TO taleshelf_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_support') THEN
    GRANT INSERT ("strictSpoilers") ON public."User" TO taleshelf_support;
  END IF;
END $$;
