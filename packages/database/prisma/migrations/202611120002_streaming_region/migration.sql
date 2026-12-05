-- Country for streaming availability; null keeps the server default region.
ALTER TABLE "User" ADD COLUMN "streamingRegion" VARCHAR(2)
  CHECK ("streamingRegion" IS NULL OR "streamingRegion" ~ '^[A-Z]{2}$');
