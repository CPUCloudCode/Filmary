-- Watch circles, second step (F04): follow a series together, vote by link without an account,
-- and automatic suggestions from the watchlists members chose to share.

-- One shared position per series and circle (0/0: not started). Every member writes only this
-- position; nobody's own progress changes unless that person takes it over themselves.
CREATE TABLE "WatchCircleSeries" (
  "id" UUID NOT NULL,
  "circleId" UUID NOT NULL,
  "mediaId" UUID NOT NULL,
  "season" INTEGER NOT NULL DEFAULT 0,
  "episode" INTEGER NOT NULL DEFAULT 0,
  "addedById" UUID,
  "updatedById" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WatchCircleSeries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WatchCircleSeries_position_check"
    CHECK ("season" >= 0 AND "episode" >= 0 AND ("season" = 0) = ("episode" = 0))
);
CREATE UNIQUE INDEX "WatchCircleSeries_circleId_mediaId_key" ON "WatchCircleSeries"("circleId", "mediaId");
CREATE INDEX "WatchCircleSeries_mediaId_idx" ON "WatchCircleSeries"("mediaId");
ALTER TABLE "WatchCircleSeries"
  ADD CONSTRAINT "WatchCircleSeries_circleId_fkey" FOREIGN KEY ("circleId")
    REFERENCES "WatchCircle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "WatchCircleSeries_mediaId_fkey" FOREIGN KEY ("mediaId")
    REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "WatchCircleSeries_addedById_fkey" FOREIGN KEY ("addedById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WatchCircleSeries_updatedById_fkey" FOREIGN KEY ("updatedById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Opt-ins per membership, both off by default.
ALTER TABLE "WatchCircleMember"
  ADD COLUMN "shareWatchlist" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "shareServices" BOOLEAN NOT NULL DEFAULT false;

-- Vote link: plain random token like party links (it is meant to be shared), with an expiry.
ALTER TABLE "WatchCircle"
  ADD COLUMN "linkToken" VARCHAR(64),
  ADD COLUMN "linkExpiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "linkById" UUID,
  ADD CONSTRAINT "WatchCircle_link_check"
    CHECK (("linkToken" IS NULL) = ("linkExpiresAt" IS NULL)),
  ADD CONSTRAINT "WatchCircle_linkById_fkey" FOREIGN KEY ("linkById")
    REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "WatchCircle_linkToken_key" ON "WatchCircle"("linkToken");

-- People who voted through the link: a name and a hashed personal token, nothing else.
CREATE TABLE "WatchCircleGuest" (
  "id" UUID NOT NULL,
  "circleId" UUID NOT NULL,
  "name" VARCHAR(40) NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WatchCircleGuest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WatchCircleGuest_tokenHash_key" ON "WatchCircleGuest"("tokenHash");
CREATE INDEX "WatchCircleGuest_circleId_idx" ON "WatchCircleGuest"("circleId");
ALTER TABLE "WatchCircleGuest"
  ADD CONSTRAINT "WatchCircleGuest_circleId_fkey" FOREIGN KEY ("circleId")
    REFERENCES "WatchCircle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "WatchCircleGuestVote" (
  "candidateId" UUID NOT NULL,
  "guestId" UUID NOT NULL,
  "vote" VARCHAR(5) NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WatchCircleGuestVote_pkey" PRIMARY KEY ("candidateId", "guestId"),
  CONSTRAINT "WatchCircleGuestVote_vote_check" CHECK ("vote" IN ('YES', 'MAYBE', 'NO'))
);
CREATE INDEX "WatchCircleGuestVote_guestId_idx" ON "WatchCircleGuestVote"("guestId");
ALTER TABLE "WatchCircleGuestVote"
  ADD CONSTRAINT "WatchCircleGuestVote_candidateId_fkey" FOREIGN KEY ("candidateId")
    REFERENCES "WatchCircleCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "WatchCircleGuestVote_guestId_fkey" FOREIGN KEY ("guestId")
    REFERENCES "WatchCircleGuest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A series moved on: other members hear about it (app only, same switch as other circle news).
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_circleEvent_check";
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_circleEvent_check"
  CHECK ("circleEvent" IS NULL OR "circleEvent" IN ('INVITE', 'JOINED', 'PROGRESS'));

-- Guests of a link that expired or was replaced more than 30 days ago are removed with their votes.
CREATE OR REPLACE FUNCTION taleshelf_prune_circle_guests() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE removed integer;
BEGIN
  DELETE FROM public."WatchCircleGuest" g USING public."WatchCircle" c
    WHERE c.id = g."circleId"
      AND (c."linkExpiresAt" IS NULL OR c."linkExpiresAt" < now() - interval '30 days')
      AND g."createdAt" < now() - interval '30 days';
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END $$;
REVOKE ALL ON FUNCTION taleshelf_prune_circle_guests() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT EXECUTE ON FUNCTION taleshelf_prune_circle_guests() TO taleshelf_worker;
  END IF;
END $$;
