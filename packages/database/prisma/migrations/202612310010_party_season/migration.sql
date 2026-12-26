-- Watch nights for a series may be about one season (0: specials); null means the whole title.
-- A number instead of a reference: seasons are re-imported from TMDB.
ALTER TABLE "WatchParty" ADD COLUMN "season" SMALLINT
  CONSTRAINT "WatchParty_season_check" CHECK ("season" BETWEEN 0 AND 999);
