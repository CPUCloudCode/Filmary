-- Who watched along on a viewing (private), and notices for tagged friends.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WATCH_TAG';

ALTER TABLE "WatchEvent"
  ADD COLUMN "withFriends" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  ADD COLUMN "withNames" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "joinedFromId" UUID;

ALTER TABLE "Notification" ADD COLUMN "watchEventId" UUID;
CREATE INDEX "Notification_watchEventId_idx" ON "Notification"("watchEventId");
ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_watchEventId_fkey" FOREIGN KEY ("watchEventId")
  REFERENCES "WatchEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep old import undo snapshots comparable with viewing rows that have no companions.
UPDATE "ImportRow" r SET "changes" = jsonb_set(r."changes", '{watches}', (
  SELECT coalesce(jsonb_agg(w || '{"withFriends":[],"withNames":[],"joinedFromId":null}'::jsonb
    ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements(r."changes"->'watches') WITH ORDINALITY AS t(w, n)))
WHERE jsonb_typeof(r."changes"->'watches') = 'array'
  AND r."changes"->'watches' <> '[]'::jsonb;
