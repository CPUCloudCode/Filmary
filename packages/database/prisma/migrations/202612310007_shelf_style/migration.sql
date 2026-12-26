-- Design of the shelf on the profile (see `shelfStyleOf`), saved through PATCH /me/preferences.
ALTER TABLE "User" ADD COLUMN "shelfStyle" VARCHAR(16) NOT NULL DEFAULT 'glow';
-- "User" uses column-level grants since 202612090002_staff_authority.
GRANT INSERT ("shelfStyle"), UPDATE ("shelfStyle") ON public."User" TO taleshelf_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_support') THEN
    GRANT INSERT ("shelfStyle") ON public."User" TO taleshelf_support;
  END IF;
END $$;
