-- "User" uses column-level grants since 202612090002_staff_authority: the app saves own criteria
-- settings (PUT /me/criteria) and the opt-in for community means (PATCH /me/preferences).
GRANT INSERT ("criteriaSettings", "criteriaShare"), UPDATE ("criteriaSettings", "criteriaShare")
  ON public."User" TO taleshelf_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_support') THEN
    GRANT INSERT ("criteriaSettings", "criteriaShare") ON public."User" TO taleshelf_support;
  END IF;
END $$;
