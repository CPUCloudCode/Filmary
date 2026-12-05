-- Launch phase in which an account joined. Existing accounts keep no badge.
CREATE TYPE "EarlyAccess" AS ENUM ('ALPHA', 'BETA');
ALTER TABLE "User" ADD COLUMN "earlyAccess" "EarlyAccess";
