-- Published lists in every app language: name, description and source per language, plus the
-- language a list was written in. English and that original language always exist.
CREATE FUNCTION taleshelf_list_texts_valid(original text, texts jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN jsonb_typeof(texts) IS DISTINCT FROM 'object' THEN false ELSE
    texts ? 'en' AND texts ? original
    AND (SELECT coalesce(bool_and(coalesce(
        entry.key IN ('de','en','fr','es','it')
        AND jsonb_typeof(entry.value->'title') = 'string'
        AND length(trim(entry.value->>'title')) >= 3 AND length(entry.value->>'title') <= 80
        AND jsonb_typeof(entry.value->'description') = 'string'
        AND length(entry.value->>'description') <= 500
        AND (jsonb_typeof(entry.value->'sourceUrl') = 'null'
          OR (entry.value->>'sourceUrl' LIKE 'https://%' AND length(entry.value->>'sourceUrl') <= 300)),
      false)), false) FROM jsonb_each(texts) entry)
  END
$$;

ALTER TABLE "PublicList" ADD COLUMN "language" VARCHAR(2), ADD COLUMN "texts" JSONB;
ALTER TABLE "PublicListProposal" ADD COLUMN "language" VARCHAR(2), ADD COLUMN "texts" JSONB;
-- Lists were not released before this migration; what a development database holds counts as English.
UPDATE "PublicList" SET "language" = 'en', "texts" = jsonb_build_object('en',
  jsonb_build_object('title', "title", 'description', "description", 'sourceUrl', "sourceUrl"));
UPDATE "PublicListProposal" SET "language" = 'en', "texts" = jsonb_build_object('en',
  jsonb_build_object('title', "title", 'description', "description", 'sourceUrl', "sourceUrl"));

DROP INDEX "PublicList_official_title_key";
ALTER TABLE "PublicList" DROP CONSTRAINT "PublicList_values_check",
  DROP COLUMN "title", DROP COLUMN "description", DROP COLUMN "sourceUrl",
  ALTER COLUMN "language" SET NOT NULL, ALTER COLUMN "texts" SET NOT NULL,
  ADD CONSTRAINT "PublicList_values_check" CHECK (
    "kind" IN ('COMMUNITY','OFFICIAL') AND "status" IN ('PUBLISHED','ARCHIVED')
    AND "version" > 0
    -- Official lists belong to nobody.
    AND ("kind" = 'COMMUNITY' OR ("authorId" IS NULL AND "customListId" IS NULL AND "bookListId" IS NULL))
    AND num_nonnulls("customListId", "bookListId") <= 1),
  ADD CONSTRAINT "PublicList_texts_check" CHECK (taleshelf_list_texts_valid("language", "texts"));
ALTER TABLE "PublicListProposal" DROP CONSTRAINT "PublicListProposal_values_check",
  DROP COLUMN "title", DROP COLUMN "description", DROP COLUMN "sourceUrl",
  ALTER COLUMN "language" SET NOT NULL, ALTER COLUMN "texts" SET NOT NULL,
  ADD CONSTRAINT "PublicListProposal_values_check" CHECK (
    "kind" IN ('COMMUNITY','OFFICIAL')
    AND "status" IN ('PENDING','CHANGES_REQUESTED','APPROVED','REJECTED','WITHDRAWN')
    AND "revision" > 0
    AND jsonb_typeof("items") = 'array' AND jsonb_array_length("items") BETWEEN 2 AND 500
    AND ("status" <> 'APPROVED' OR "listId" IS NOT NULL)
    AND ("kind" = 'COMMUNITY' OR ("customListId" IS NULL AND "bookListId" IS NULL))
    AND num_nonnulls("customListId", "bookListId") <= 1),
  ADD CONSTRAINT "PublicListProposal_texts_check" CHECK (taleshelf_list_texts_valid("language", "texts"));
-- One official list per subject. The API also compares the names in the other languages.
CREATE UNIQUE INDEX "PublicList_official_title_key" ON "PublicList"(lower("texts"->'en'->>'title'))
  WHERE "kind" = 'OFFICIAL' AND "status" = 'PUBLISHED';
