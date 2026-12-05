-- Favourite characters: a role in a film or series ("<Media id>_<TMDB person id>").
ALTER TYPE "FavoriteKind" ADD VALUE 'CHARACTER';

-- The new enum label cannot be used before this transaction commits, so compare as text.
ALTER TABLE "FavoriteEntity" DROP CONSTRAINT "favorite_external_id_format";
ALTER TABLE "FavoriteEntity" ADD CONSTRAINT "favorite_external_id_format" CHECK (
  "externalId" ~ '^[1-9][0-9]{0,11}$'
  OR ("kind"::text = 'AUTHOR'
    AND "externalId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  OR ("kind"::text = 'CHARACTER'
    AND "externalId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[1-9][0-9]{0,11}$'));
