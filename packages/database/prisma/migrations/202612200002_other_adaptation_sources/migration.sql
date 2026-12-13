ALTER TABLE "Media" ADD COLUMN "otherAdaptationSources" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Media" ADD CONSTRAINT "Media_otherAdaptationSources_check"
  CHECK (jsonb_typeof("otherAdaptationSources") = 'array');
