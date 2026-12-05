-- Optional private viewing details: where a title was watched and a short note. Both columns
-- are part of the account export through the existing WatchEvent rows.
ALTER TABLE "WatchEvent"
  ADD COLUMN "place" VARCHAR(12),
  ADD COLUMN "note" VARCHAR(500) NOT NULL DEFAULT '',
  ADD CONSTRAINT "WatchEvent_place_check"
    CHECK ("place" IS NULL OR "place" IN ('CINEMA', 'HOME', 'FRIENDS', 'TRAVEL', 'EVENT'));
-- The own diary filters by place.
CREATE INDEX "WatchEvent_userId_place_watchedAt_idx" ON "WatchEvent"("userId", "place", "watchedAt")
  WHERE "place" IS NOT NULL;

-- Import undo deletes a created viewing only while it still equals its stored snapshot. Snapshots
-- taken before this migration get the new columns with their defaults, so undo keeps working.
UPDATE "ImportRow" r SET "changes" = jsonb_set(r."changes", '{watches}', (
  SELECT coalesce(jsonb_agg(
    CASE WHEN w ? 'note' THEN w ELSE w || '{"place": null, "note": ""}'::jsonb END
    ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements(r."changes"->'watches') WITH ORDINALITY AS t(w, n)))
WHERE jsonb_typeof(r."changes"->'watches') = 'array'
  AND jsonb_array_length(r."changes"->'watches') > 0;
