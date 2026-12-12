-- "User" uses column-level grants since 202612090002_staff_authority: the app saves the
-- favourites layout (blocks, order, ranking switch) through PATCH /me/preferences.
GRANT INSERT ("favoritesLayout"), UPDATE ("favoritesLayout") ON public."User" TO filmary_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'filmary_support') THEN
    GRANT INSERT ("favoritesLayout") ON public."User" TO filmary_support;
  END IF;
END $$;
