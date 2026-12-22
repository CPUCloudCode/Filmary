-- Author favourites use the Taleshelf author id (UUID); everything else stays a TMDB id.
ALTER TABLE "FavoriteEntity" DROP CONSTRAINT "favorite_external_id_format";
ALTER TABLE "FavoriteEntity" ADD CONSTRAINT "favorite_external_id_format" CHECK (
  "externalId" ~ '^[1-9][0-9]{0,11}$'
  OR ("kind" = 'AUTHOR'
    AND "externalId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
