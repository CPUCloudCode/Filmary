-- Watch nights: a host invites friends to watch one title together at a time and place.
CREATE TABLE "WatchParty" (
  "id" UUID NOT NULL PRIMARY KEY,
  "hostId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "location" VARCHAR(120) NOT NULL DEFAULT '',
  "note" VARCHAR(500) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "cancelledAt" TIMESTAMPTZ(3)
);
CREATE INDEX "WatchParty_hostId_startsAt_idx" ON "WatchParty" ("hostId", "startsAt");
CREATE INDEX "WatchParty_mediaId_idx" ON "WatchParty" ("mediaId");

CREATE TABLE "WatchPartyGuest" (
  "partyId" UUID NOT NULL REFERENCES "WatchParty"("id") ON DELETE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "response" VARCHAR(8) NOT NULL DEFAULT 'PENDING'
    CHECK ("response" IN ('PENDING', 'YES', 'MAYBE', 'NO')),
  "respondedAt" TIMESTAMPTZ(3),
  PRIMARY KEY ("partyId", "userId")
);
CREATE INDEX "WatchPartyGuest_userId_idx" ON "WatchPartyGuest" ("userId");

-- One notification type for invitations, answers, changes and cancellations.
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WATCH_PARTY';
ALTER TABLE "Notification"
  ADD COLUMN "partyId" UUID REFERENCES "WatchParty"("id") ON DELETE CASCADE,
  ADD COLUMN "partyEvent" VARCHAR(10),
  ADD COLUMN "partyResponse" VARCHAR(8);
CREATE INDEX "Notification_partyId_idx" ON "Notification" ("partyId");
