-- Own ratings by criteria for books as well (private, 1–100 per criterion).
ALTER TABLE "BookEntry" ADD COLUMN "criteria" JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "BookEntry" ADD CONSTRAINT "book_entry_criteria_object"
  CHECK (jsonb_typeof("criteria") = 'object');

-- Optional: derive the overall score from the criteria; off by default, an existing score is
-- only replaced after the person confirms.
ALTER TABLE "User" ADD COLUMN "criteriaAutoScore" BOOLEAN NOT NULL DEFAULT false;
