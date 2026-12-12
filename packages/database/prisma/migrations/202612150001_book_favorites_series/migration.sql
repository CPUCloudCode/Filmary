-- A favourite book no longer needs a reading status: like films and series, an entry may be a
-- pure favourite (status NULL) that does not appear on the shelf.
ALTER TABLE "BookEntry" ALTER COLUMN "status" DROP NOT NULL;
ALTER TABLE "BookEntry" ADD CONSTRAINT "BookEntry_status_or_favorite" CHECK (
  status IS NOT NULL OR (favorite AND "completedAt" IS NULL)
);

-- Whole book series as favourites (externalId = Hardcover series id, e.g. "s55082").
ALTER TYPE "FavoriteKind" ADD VALUE IF NOT EXISTS 'BOOK_SERIES';

-- Which favourite blocks the profile overview shows, in which order (see `favoritesLayoutOf`).
ALTER TABLE "User" ADD COLUMN "favoritesLayout" JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "User" ADD CONSTRAINT "User_favoritesLayout_object"
  CHECK (jsonb_typeof("favoritesLayout") = 'object');
