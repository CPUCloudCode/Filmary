-- Mail proof for verification: organisations and film & TV can prove a request with a code sent
-- to an address on the domain of their website instead of a code in a channel bio. A confirmed
-- address does not verify on its own; one admin or two moderators still decide. Five codes per
-- request, then a moderator unlocks sending again. Only a keyed hash of the code is stored.
ALTER TABLE "VerificationRequest"
  ADD COLUMN "method" VARCHAR(8) NOT NULL DEFAULT 'CHANNEL',
  ADD COLUMN "email" VARCHAR(254),
  ADD COLUMN "emailCodeHash" VARCHAR(64),
  ADD COLUMN "emailCodeExpiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "emailAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "emailSends" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "emailSentAt" TIMESTAMPTZ(3),
  ADD COLUMN "emailVerifiedAt" TIMESTAMPTZ(3),
  ADD COLUMN "emailUnlocks" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "VerificationRequest_method_check" CHECK ("method" IN ('CHANNEL', 'EMAIL')),
  ADD CONSTRAINT "VerificationRequest_email_check" CHECK ("method" <> 'EMAIL' OR "email" IS NOT NULL),
  ADD CONSTRAINT "VerificationRequest_email_counts_check"
    CHECK ("emailAttempts" >= 0 AND "emailSends" >= 0 AND "emailUnlocks" >= 0);

-- Moderators unlocking code mails is announced in the app as well.
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_verificationEvent_check";
ALTER TABLE "Notification" ALTER COLUMN "verificationEvent" TYPE VARCHAR(10);
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_verificationEvent_check"
  CHECK ("verificationEvent" IS NULL
    OR "verificationEvent" IN ('APPROVED', 'REJECTED', 'REVOKED', 'UNLOCKED'));

-- The worker delivers a code mail only while it still applies: the request is open, uses the
-- mail proof, is not confirmed yet and still names this address.
CREATE FUNCTION taleshelf_verification_mail_open(request_id uuid, address text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."VerificationRequest" r
    WHERE r.id = request_id AND r."status" = 'PENDING' AND r."method" = 'EMAIL'
      AND r."emailVerifiedAt" IS NULL AND lower(r."email") = lower(address)
  );
$$;
REVOKE ALL ON FUNCTION taleshelf_verification_mail_open(uuid, text) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_verification_mail_open(uuid, text) TO taleshelf_worker;
