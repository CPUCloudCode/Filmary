-- Trakt membership tier from /users/settings (MEMBER, VIP or VIP_EP) and the opt-in profile badge.
ALTER TABLE "TraktConnection" ADD COLUMN "tier" VARCHAR(8) NOT NULL DEFAULT 'MEMBER';
ALTER TABLE "TraktConnection" ADD COLUMN "showBadge" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TraktConnection" ADD CONSTRAINT "TraktConnection_tier_check"
  CHECK ("tier" IN ('MEMBER', 'VIP', 'VIP_EP'));
