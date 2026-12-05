-- Completed rewatches of a title (AniList "repeat"); catch-up viewings carry the watch time.
ALTER TABLE "UserMediaEntry" ADD COLUMN "rewatchCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "UserMediaEntry_rewatchCount_check" CHECK ("rewatchCount" >= 0);
