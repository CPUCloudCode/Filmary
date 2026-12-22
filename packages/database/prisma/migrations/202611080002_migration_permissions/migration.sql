-- The runtime may never alter Prisma's migration ledger.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_app') THEN
    REVOKE ALL ON TABLE "_prisma_migrations" FROM taleshelf_app;
  END IF;
END
$$;

-- Branch before reading record-specific fields, so valid metadata from every table works.
CREATE OR REPLACE FUNCTION enforce_media_kind() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind "MediaType";
BEGIN
  IF TG_TABLE_NAME = 'Media' THEN
    IF NEW.type <> OLD.type THEN RAISE EXCEPTION 'Media type is immutable'; END IF;
    RETURN NEW;
  END IF;
  SELECT type INTO kind FROM "Media" WHERE id = NEW."mediaId";
  CASE TG_TABLE_NAME
    WHEN 'Season' THEN
      IF kind <> 'TV' THEN RAISE EXCEPTION 'Only TV titles may have seasons'; END IF;
    WHEN 'ExternalReference' THEN
      IF kind <> NEW.type THEN RAISE EXCEPTION 'External reference type must match media'; END IF;
    WHEN 'WatchEvent' THEN
      IF NEW."episodeId" IS NULL AND kind <> 'MOVIE' THEN RAISE EXCEPTION 'TV watches require an episode'; END IF;
    ELSE
      RAISE EXCEPTION 'Unexpected media-kind trigger target';
  END CASE;
  RETURN NEW;
END $$;
