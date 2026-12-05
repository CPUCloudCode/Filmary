-- Own order for favourite titles, people, studios and networks. Existing rows keep their current order (null).
ALTER TABLE "UserMediaEntry" ADD COLUMN "favoritePosition" INTEGER;
ALTER TABLE "FavoriteEntity" ADD COLUMN "position" INTEGER;
