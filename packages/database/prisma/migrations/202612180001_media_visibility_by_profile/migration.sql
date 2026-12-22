BEGIN;

-- An omitted value reaches the trigger as NULL, before the NOT NULL check. An explicit
-- choice (including PUBLIC on a private profile) stays a choice and never bypasses access checks.
ALTER TABLE public."UserMediaEntry" ALTER COLUMN visibility DROP DEFAULT;
CREATE FUNCTION public.taleshelf_default_media_entry_visibility() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  SELECT CASE WHEN profile.visibility = 'PRIVATE' THEN 'PRIVATE'::public."Visibility"
    ELSE 'PUBLIC'::public."Visibility" END
  INTO NEW.visibility
  FROM public."User" AS profile
  WHERE profile.id = NEW."userId";
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taleshelf_default_media_entry_visibility() FROM PUBLIC;
CREATE TRIGGER taleshelf_media_entry_visibility_on_insert
  BEFORE INSERT ON public."UserMediaEntry"
  FOR EACH ROW WHEN (NEW.visibility IS NULL)
  EXECUTE FUNCTION public.taleshelf_default_media_entry_visibility();

COMMIT;
