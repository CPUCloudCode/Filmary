-- Uploaded covers are referenced by their API path (/api/books/covers/<uuid>), next to https URLs.
ALTER TABLE "BookWork" DROP CONSTRAINT "BookWork_sources_check";
ALTER TABLE "BookWork" ADD CONSTRAINT "BookWork_sources_check" CHECK (
  jsonb_typeof("characters") = 'array' AND jsonb_array_length("characters") <= 80
  AND jsonb_typeof("fieldSources") = 'object'
  AND ("coverUrl" IS NULL OR "coverUrl" ~ '^https://'
    OR "coverUrl" ~ '^/api/books/covers/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  AND ("seriesPosition" IS NULL OR "seriesName" IS NOT NULL));

ALTER TABLE "BookEdition" DROP CONSTRAINT "BookEdition_sources_check";
ALTER TABLE "BookEdition" ADD CONSTRAINT "BookEdition_sources_check" CHECK (
  length("description") <= 20000 AND jsonb_typeof("fieldSources") = 'object'
  AND ("coverUrl" IS NULL OR "coverUrl" ~ '^https://'
    OR "coverUrl" ~ '^/api/books/covers/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
