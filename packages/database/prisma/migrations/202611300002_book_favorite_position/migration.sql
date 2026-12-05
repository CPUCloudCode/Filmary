-- Own order of favourite books, like "UserMediaEntry"."favoritePosition" for films and series.
ALTER TABLE "BookEntry" ADD COLUMN "favoritePosition" INTEGER;
CREATE INDEX "BookEntry_userId_favorite_position_idx" ON "BookEntry" ("userId", "favoritePosition") WHERE "favorite" = true;
