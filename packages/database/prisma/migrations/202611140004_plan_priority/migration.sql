-- Private planning on library entries: priority (0 none, 1 someday, 2 soon, 3 next) and a
-- snooze date until which the title stays out of the watchlist and suggestions.
ALTER TABLE "UserMediaEntry"
  ADD COLUMN "priority" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "snoozedUntil" DATE,
  ADD CONSTRAINT "UserMediaEntry_priority_check" CHECK ("priority" BETWEEN 0 AND 3);
