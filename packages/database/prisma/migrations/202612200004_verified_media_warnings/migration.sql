ALTER TABLE "Media" ADD COLUMN "verifiedWarnings" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Media" ADD CONSTRAINT "Media_verifiedWarnings_check"
  CHECK (jsonb_typeof("verifiedWarnings") = 'array');
