-- Own ratings by criteria (F05): optional, private, internal 1–100 scale. Only the overall
-- rating counts towards community figures; the criteria stay with the owner.
ALTER TABLE "UserMediaEntry" ADD COLUMN "criteria" JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "UserMediaEntry" ADD CONSTRAINT "user_media_entry_criteria_object"
  CHECK (jsonb_typeof("criteria") = 'object');
