-- Who sees the own streaming subscriptions on title pages: accepted friends (new accounts) or
-- nobody. Existing accounts kept them private so far and stay private until they choose.
ALTER TABLE "User" ADD COLUMN "streamingVisibility" "Visibility" NOT NULL DEFAULT 'FOLLOWERS';
UPDATE "User" SET "streamingVisibility" = 'PRIVATE';
ALTER TABLE "User" ADD CONSTRAINT "User_streamingVisibility_check"
  CHECK ("streamingVisibility" IN ('FOLLOWERS', 'PRIVATE'));
