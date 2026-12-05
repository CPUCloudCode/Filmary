-- Own calendar: a private day and time to watch a title, movable by drag and drop.
ALTER TABLE "UserMediaEntry" ADD COLUMN "plannedAt" TIMESTAMPTZ(3);
CREATE INDEX "UserMediaEntry_userId_plannedAt_idx" ON "UserMediaEntry" ("userId", "plannedAt")
  WHERE "plannedAt" IS NOT NULL;

-- Invitations: without a date they are an open suggestion ("watch this with me?"); a cinema
-- visit or a night at home; people without an account join by name only.
ALTER TABLE "WatchParty" ALTER COLUMN "startsAt" DROP NOT NULL;
ALTER TABLE "WatchParty" ADD COLUMN "kind" VARCHAR(8) NOT NULL DEFAULT 'HOME';
ALTER TABLE "WatchParty" ADD CONSTRAINT "watch_party_kind" CHECK ("kind" IN ('HOME', 'CINEMA'));
ALTER TABLE "WatchParty" ADD COLUMN "guestNames" VARCHAR(40)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(40)[];

-- A guest may suggest another date; the host can take it over for everyone.
ALTER TABLE "WatchPartyGuest" ADD COLUMN "proposedAt" TIMESTAMPTZ(3);
