-- Own ratings of people: score, optional criteria and an optional short review.
CREATE TABLE "PersonRating" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "personId" INTEGER NOT NULL,
  "rating" SMALLINT NOT NULL,
  "criteria" JSONB NOT NULL DEFAULT '{}',
  "body" VARCHAR(2000) NOT NULL DEFAULT '',
  "visibility" "Visibility" NOT NULL DEFAULT 'PUBLIC',
  "hiddenAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PersonRating_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PersonRating_person_check" CHECK ("personId" > 0),
  CONSTRAINT "PersonRating_rating_check" CHECK ("rating" BETWEEN 1 AND 100),
  CONSTRAINT "PersonRating_criteria_check" CHECK (jsonb_typeof("criteria") = 'object'),
  CONSTRAINT "PersonRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PersonRating_userId_personId_key" ON "PersonRating"("userId", "personId");
CREATE INDEX "PersonRating_personId_updatedAt_idx" ON "PersonRating"("personId", "updatedAt" DESC);

-- Private account export: own person ratings and reviews.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_people;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; rows jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_people(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."createdAt"), '[]') INTO rows
    FROM public."PersonRating" r WHERE r."userId" = owner_id;
  RETURN result || jsonb_build_object('PersonRating', rows);
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_people(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
