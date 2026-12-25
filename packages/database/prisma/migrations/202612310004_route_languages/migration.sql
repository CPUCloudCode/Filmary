-- Viewing routes in every app language, like published lists: name, description and source per
-- language, the language a route was written in, and notes per language on the steps.
ALTER TABLE "ViewingRoute" ADD COLUMN "language" VARCHAR(2), ADD COLUMN "texts" JSONB;
-- Existing routes were written in the language their author used the app in.
UPDATE "ViewingRoute" route SET "language" = coalesce(
  (SELECT left(member."locale", 2) FROM "User" member WHERE member."id" = route."authorId"
    AND left(member."locale", 2) IN ('de','en','fr','es','it')), 'de');
UPDATE "ViewingRoute" SET
  "texts" = jsonb_build_object("language",
    jsonb_build_object('title', "title", 'description', "description", 'sourceUrl', "sourceUrl")),
  "steps" = (SELECT jsonb_agg((entry.step - 'note') || jsonb_build_object('notes',
      CASE WHEN coalesce(trim(entry.step->>'note'), '') = '' THEN '{}'::jsonb
        ELSE jsonb_build_object("language", entry.step->>'note') END) ORDER BY entry.place)
    FROM jsonb_array_elements("steps") WITH ORDINALITY entry(step, place));

ALTER TABLE "ViewingRoute" DROP CONSTRAINT "ViewingRoute_values_check",
  DROP COLUMN "title", DROP COLUMN "description", DROP COLUMN "sourceUrl",
  ALTER COLUMN "language" SET NOT NULL, ALTER COLUMN "texts" SET NOT NULL,
  ADD CONSTRAINT "ViewingRoute_values_check" CHECK (
    "status" IN ('PENDING','CHANGES_REQUESTED','APPROVED','REJECTED','WITHDRAWN','SUPERSEDED','ARCHIVED')
    AND "revision" > 0 AND "version" > 0
    AND jsonb_typeof("steps") = 'array' AND jsonb_array_length("steps") BETWEEN 2 AND 40
    AND ("status" NOT IN ('APPROVED','SUPERSEDED','ARCHIVED') OR "publishedAt" IS NOT NULL)
    AND ("replacesId" IS NULL OR "replacesId" <> "id")),
  -- The API asks for English. Routes from before may lack it until someone adds it, so their
  -- original stands in for the check.
  ADD CONSTRAINT "ViewingRoute_texts_check" CHECK (
    jsonb_typeof("texts") = 'object' AND taleshelf_list_texts_valid("language",
      jsonb_build_object('en', "texts"->("language"::text)) || "texts"));
