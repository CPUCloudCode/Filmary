-- Watch nights: guests may add dates to a poll (when the host allows it), and link guests may
-- ask for reminders and changes by e-mail (double opt-in, address cleared after the night).
ALTER TABLE "WatchParty" ADD COLUMN "guestOptions" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "WatchPartyInvitee"
  ADD COLUMN "email" VARCHAR(254),
  ADD COLUMN "emailConfirmedAt" TIMESTAMPTZ(3),
  ADD COLUMN "emailLocale" VARCHAR(5),
  ADD COLUMN "timezone" VARCHAR(64),
  -- The guest's personal link, encrypted, so reminders can lead back to the invitation.
  ADD COLUMN "emailLink" TEXT,
  ADD CONSTRAINT "WatchPartyInvitee_emailConfirmed_check"
    CHECK ("emailConfirmedAt" IS NULL OR "email" IS NOT NULL),
  ADD CONSTRAINT "WatchPartyInvitee_emailLink_check"
    CHECK (("email" IS NULL) = ("emailLink" IS NULL));

ALTER TABLE "WatchPartyOption"
  ADD COLUMN "addedByUserId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
  ADD COLUMN "addedByInviteeId" UUID REFERENCES "WatchPartyInvitee"("id") ON DELETE SET NULL,
  ADD CONSTRAINT "WatchPartyOption_addedBy_check"
    CHECK (num_nonnulls("addedByUserId", "addedByInviteeId") <= 1);
CREATE INDEX "WatchPartyOption_addedByUserId_idx" ON "WatchPartyOption" ("addedByUserId")
  WHERE "addedByUserId" IS NOT NULL;
CREATE INDEX "WatchPartyOption_addedByInviteeId_idx" ON "WatchPartyOption" ("addedByInviteeId")
  WHERE "addedByInviteeId" IS NOT NULL;

-- The worker delivers a link guest's mail only if it still applies: the address is unchanged
-- (and confirmed, except for the confirmation itself), the guest has not declined, and the
-- night is still on (a reminder: still at the time it was queued for; a cancellation: called
-- off). It never reads the tables themselves.
CREATE FUNCTION taleshelf_party_guest_mail(invitee_id uuid, address text, kind text, starts_at timestamptz)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."WatchPartyInvitee" i
    JOIN public."WatchParty" p ON p.id = i."partyId"
    WHERE i.id = taleshelf_party_guest_mail.invitee_id
      AND i.email = taleshelf_party_guest_mail.address
      -- Qualified: "kind" alone would be the party's own column.
      AND CASE taleshelf_party_guest_mail.kind
        WHEN 'CONFIRM' THEN i."emailConfirmedAt" IS NULL AND p."cancelledAt" IS NULL
        WHEN 'CANCELLED' THEN i."emailConfirmedAt" IS NOT NULL AND p."cancelledAt" IS NOT NULL
          AND i.response <> 'NO'
        WHEN 'CHANGED' THEN i."emailConfirmedAt" IS NOT NULL AND p."cancelledAt" IS NULL
          AND i.response <> 'NO'
        WHEN 'REMINDER' THEN i."emailConfirmedAt" IS NOT NULL AND p."cancelledAt" IS NULL
          AND i.response <> 'NO' AND p."startsAt" = taleshelf_party_guest_mail.starts_at
        ELSE false
      END
  );
$$;
REVOKE ALL ON FUNCTION taleshelf_party_guest_mail(uuid, text, text, timestamptz) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_party_guest_mail(uuid, text, text, timestamptz) TO taleshelf_worker;

-- Addresses only serve the one night: a day after it (or after a cancellation, or 180 days
-- after an undated invitation was made) they are removed.
CREATE FUNCTION taleshelf_party_guest_mail_cleanup() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE cleared integer;
BEGIN
  UPDATE public."WatchPartyInvitee" i
  SET email = NULL, "emailConfirmedAt" = NULL, "emailLink" = NULL
  FROM public."WatchParty" p
  WHERE p.id = i."partyId" AND i.email IS NOT NULL
    AND (p."cancelledAt" < now() - interval '1 day'
      OR p."startsAt" < now() - interval '1 day'
      OR (p."startsAt" IS NULL AND p."createdAt" < now() - interval '180 days'));
  GET DIAGNOSTICS cleared = ROW_COUNT;
  RETURN cleared;
END $$;
REVOKE ALL ON FUNCTION taleshelf_party_guest_mail_cleanup() FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_party_guest_mail_cleanup() TO taleshelf_worker;
