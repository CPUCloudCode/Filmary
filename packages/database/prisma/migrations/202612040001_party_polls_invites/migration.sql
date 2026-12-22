-- Date polls: instead of one date the host offers up to six; guests (with or without an account)
-- vote yes, maybe or no per option. Fixing a date closes the poll and turns the votes for it into
-- answers. Votes are kept per guest as { optionId: "YES" | "MAYBE" | "NO" }.
CREATE TABLE "WatchPartyOption" (
  "id" UUID NOT NULL,
  "partyId" UUID NOT NULL,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "WatchPartyOption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WatchPartyOption_partyId_fkey" FOREIGN KEY ("partyId")
    REFERENCES "WatchParty"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WatchPartyOption_partyId_startsAt_key" ON "WatchPartyOption" ("partyId", "startsAt");
ALTER TABLE "WatchPartyGuest" ADD COLUMN "votes" JSONB NOT NULL DEFAULT '{}';

-- Link invitations: the host shares one link (or sends personal ones by e-mail); people without
-- an account answer with their name. The shared link is a capability for this party only and can
-- be renewed or switched off; personal links are stored as SHA-256 hashes. E-mail addresses are
-- used once for sending and never stored.
ALTER TABLE "WatchParty" ADD COLUMN "inviteToken" VARCHAR(43);
CREATE UNIQUE INDEX "WatchParty_inviteToken_key" ON "WatchParty" ("inviteToken");
CREATE TABLE "WatchPartyInvitee" (
  "id" UUID NOT NULL,
  "partyId" UUID NOT NULL,
  "name" VARCHAR(40) NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "response" VARCHAR(8) NOT NULL DEFAULT 'PENDING',
  "respondedAt" TIMESTAMPTZ(3),
  "proposedAt" TIMESTAMPTZ(3),
  "votes" JSONB NOT NULL DEFAULT '{}',
  "viaMail" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WatchPartyInvitee_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WatchPartyInvitee_partyId_fkey" FOREIGN KEY ("partyId")
    REFERENCES "WatchParty"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "watch_party_invitee_response" CHECK ("response" IN ('PENDING', 'YES', 'MAYBE', 'NO'))
);
CREATE UNIQUE INDEX "WatchPartyInvitee_tokenHash_key" ON "WatchPartyInvitee" ("tokenHash");
CREATE INDEX "WatchPartyInvitee_partyId_idx" ON "WatchPartyInvitee" ("partyId");

-- Notices about answers of link guests carry the guest's name (no account to point at).
-- Notification."message" already holds short free text and is reused for it.

-- The worker delivers a personal invitation only while it is still valid: the link guest has not
-- been removed and the invitation is not cancelled. It never reads the tables themselves.
CREATE FUNCTION taleshelf_party_invite_open(invitee_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."WatchPartyInvitee" i
    JOIN public."WatchParty" p ON p.id = i."partyId"
    WHERE i.id = invitee_id AND p."cancelledAt" IS NULL
  );
$$;
REVOKE ALL ON FUNCTION taleshelf_party_invite_open(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_party_invite_open(uuid) TO taleshelf_worker;
