-- Release days per country for movies on someone's list (planned, watching, paused), so the
-- calendar can count down to the local cinema or streaming start.
CREATE TABLE "MediaReleaseDate" (
  "mediaId" UUID NOT NULL REFERENCES "Media"("id") ON DELETE CASCADE,
  "region" VARCHAR(2) NOT NULL CHECK ("region" ~ '^[A-Z]{2}$'),
  "kind" VARCHAR(8) NOT NULL CHECK ("kind" IN ('CINEMA', 'DIGITAL')),
  "date" DATE NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("mediaId", "region", "kind")
);
CREATE INDEX "MediaReleaseDate_region_date_idx" ON "MediaReleaseDate"("region", "date");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taleshelf_worker') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "MediaReleaseDate" TO taleshelf_worker;
  END IF;
END
$$;
