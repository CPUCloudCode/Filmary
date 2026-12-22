-- Additive books context. Existing film/TV data and identities remain intact.
-- CreateTable
CREATE TABLE "BookWork" (
    "id" UUID NOT NULL,
    "openLibraryId" VARCHAR(16),
    "title" VARCHAR(500) NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "authors" TEXT[],
    "subjects" TEXT[],
    "firstPublishedYear" INTEGER,
    "coverId" BIGINT,
    "providerData" JSONB NOT NULL DEFAULT '{}',
    "localFields" JSONB NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "metadataUpdatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookWork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookEdition" (
    "id" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "openLibraryId" VARCHAR(16),
    "title" VARCHAR(500) NOT NULL,
    "language" VARCHAR(3),
    "publishers" TEXT[],
    "publishDate" VARCHAR(80),
    "pageCount" INTEGER,
    "format" VARCHAR(100),
    "coverId" BIGINT,
    "providerData" JSONB NOT NULL DEFAULT '{}',
    "localFields" JSONB NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "metadataUpdatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookEdition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookIsbn" (
    "isbn" VARCHAR(13) NOT NULL,
    "editionId" UUID NOT NULL,

    CONSTRAINT "BookIsbn_pkey" PRIMARY KEY ("isbn")
);

-- CreateTable
CREATE TABLE "BookEntry" (
    "userId" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "editionId" UUID,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PLANNING',
    "rating" INTEGER,
    "pagesRead" INTEGER NOT NULL DEFAULT 0,
    "totalPages" INTEGER,
    "rereadCount" INTEGER NOT NULL DEFAULT 0,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
    "startedAt" DATE,
    "completedAt" DATE,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookEntry_pkey" PRIMARY KEY ("userId","workId")
);

-- CreateTable
CREATE TABLE "BookContribution" (
    "id" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "reviewerId" UUID,
    "workId" UUID,
    "editionId" UUID,
    "kind" VARCHAR(16) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,
    "decisionReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "BookContribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookReview" (
    "id" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL,
    "spoiler" BOOLEAN NOT NULL DEFAULT false,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "visibility" "Visibility" NOT NULL DEFAULT 'PRIVATE',
    "publishedAt" TIMESTAMPTZ(3),
    "hiddenAt" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookReviewReport" (
    "id" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "reviewerId" UUID,
    "reason" VARCHAR(1000) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    "decisionReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "BookReviewReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookProviderCache" (
    "key" VARCHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "negative" BOOLEAN NOT NULL DEFAULT false,
    "freshUntil" TIMESTAMPTZ(3) NOT NULL,
    "staleUntil" TIMESTAMPTZ(3) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookProviderCache_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookWork_openLibraryId_key" ON "BookWork"("openLibraryId");

-- CreateIndex
CREATE INDEX "BookWork_title_idx" ON "BookWork"("title");

-- CreateIndex
CREATE UNIQUE INDEX "BookEdition_openLibraryId_key" ON "BookEdition"("openLibraryId");

-- CreateIndex
CREATE INDEX "BookEdition_workId_createdAt_id_idx" ON "BookEdition"("workId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BookEdition_id_workId_key" ON "BookEdition"("id", "workId");

-- CreateIndex
CREATE INDEX "BookIsbn_editionId_idx" ON "BookIsbn"("editionId");

-- CreateIndex
CREATE INDEX "BookEntry_userId_status_updatedAt_idx" ON "BookEntry"("userId", "status", "updatedAt" DESC);

-- CreateIndex
CREATE INDEX "BookContribution_status_createdAt_id_idx" ON "BookContribution"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "BookContribution_authorId_createdAt_idx" ON "BookContribution"("authorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "BookReview_workId_published_createdAt_id_idx" ON "BookReview"("workId", "published", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BookReview_authorId_workId_key" ON "BookReview"("authorId", "workId");

-- CreateIndex
CREATE INDEX "BookReviewReport_status_createdAt_id_idx" ON "BookReviewReport"("status", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BookReviewReport_reviewId_reporterId_key" ON "BookReviewReport"("reviewId", "reporterId");

-- CreateIndex
CREATE INDEX "BookProviderCache_staleUntil_idx" ON "BookProviderCache"("staleUntil");

-- AddForeignKey
ALTER TABLE "BookEdition" ADD CONSTRAINT "BookEdition_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookIsbn" ADD CONSTRAINT "BookIsbn_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "BookEdition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookEntry" ADD CONSTRAINT "BookEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookEntry" ADD CONSTRAINT "BookEntry_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookEntry" ADD CONSTRAINT "BookEntry_editionId_workId_fkey" FOREIGN KEY ("editionId", "workId") REFERENCES "BookEdition"("id", "workId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "BookEdition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookReview" ADD CONSTRAINT "BookReview_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookReview" ADD CONSTRAINT "BookReview_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookReviewReport" ADD CONSTRAINT "BookReviewReport_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "BookReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookReviewReport" ADD CONSTRAINT "BookReviewReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookReviewReport" ADD CONSTRAINT "BookReviewReport_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Defense in depth, including direct SQL and future importers.
ALTER TABLE "BookWork"
  ALTER COLUMN authors SET NOT NULL, ALTER COLUMN subjects SET NOT NULL,
  ADD CONSTRAINT "BookWork_values_check" CHECK (
    length(trim(title)) BETWEEN 1 AND 500 AND length(description) <= 20000
    AND cardinality(authors) <= 20 AND cardinality(subjects) <= 40
    AND array_position(authors, NULL) IS NULL AND array_position(subjects, NULL) IS NULL
    AND ("firstPublishedYear" IS NULL OR "firstPublishedYear" BETWEEN 1 AND 3000)
    AND ("coverId" IS NULL OR "coverId" BETWEEN 1 AND 9007199254740991)
    AND revision > 0 AND jsonb_typeof("providerData") = 'object' AND jsonb_typeof("localFields") = 'object'
    AND ("openLibraryId" IS NULL OR "openLibraryId" ~ '^OL[1-9][0-9]{0,11}W$'));
ALTER TABLE "BookEdition"
  ALTER COLUMN publishers SET NOT NULL,
  ADD CONSTRAINT "BookEdition_values_check" CHECK (
    length(trim(title)) BETWEEN 1 AND 500 AND cardinality(publishers) <= 10
    AND array_position(publishers, NULL) IS NULL
    AND (language IS NULL OR language ~ '^[a-z]{3}$')
    AND ("pageCount" IS NULL OR "pageCount" BETWEEN 1 AND 100000)
    AND ("coverId" IS NULL OR "coverId" BETWEEN 1 AND 9007199254740991)
    AND revision > 0 AND jsonb_typeof("providerData") = 'object' AND jsonb_typeof("localFields") = 'object'
    AND ("openLibraryId" IS NULL OR "openLibraryId" ~ '^OL[1-9][0-9]{0,11}M$'));
ALTER TABLE "BookIsbn" ADD CONSTRAINT "BookIsbn_checksum_check" CHECK (
  isbn ~ '^97[89][0-9]{10}$' AND (
    (ascii(substr(isbn,1,1))-48) + 3*(ascii(substr(isbn,2,1))-48) +
    (ascii(substr(isbn,3,1))-48) + 3*(ascii(substr(isbn,4,1))-48) +
    (ascii(substr(isbn,5,1))-48) + 3*(ascii(substr(isbn,6,1))-48) +
    (ascii(substr(isbn,7,1))-48) + 3*(ascii(substr(isbn,8,1))-48) +
    (ascii(substr(isbn,9,1))-48) + 3*(ascii(substr(isbn,10,1))-48) +
    (ascii(substr(isbn,11,1))-48) + 3*(ascii(substr(isbn,12,1))-48) +
    (ascii(substr(isbn,13,1))-48)) % 10 = 0);
ALTER TABLE "BookEntry" ADD CONSTRAINT "BookEntry_values_check" CHECK (
  status IN ('PLANNING','READING','COMPLETED','ON_HOLD','DROPPED','REREADING')
  AND (rating IS NULL OR rating BETWEEN 1 AND 100) AND "pagesRead" BETWEEN 0 AND 100000
  AND ("totalPages" IS NULL OR ("totalPages" BETWEEN 1 AND 100000 AND "pagesRead" <= "totalPages"))
  AND "rereadCount" BETWEEN 0 AND 10000 AND revision > 0 AND length(notes) <= 10000
  AND ("completedAt" IS NULL OR status = 'COMPLETED')
  AND ("completedAt" IS NULL OR "startedAt" IS NULL OR "completedAt" >= "startedAt"));
ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_values_check" CHECK (
  kind IN ('CREATE','EDIT_WORK','EDIT_EDITION','ADD_EDITION') AND "schemaVersion" = 1
  AND status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN') AND jsonb_typeof(payload) = 'object'
  AND (kind = 'CREATE' OR "workId" IS NOT NULL)
  AND (kind <> 'EDIT_EDITION' OR "editionId" IS NOT NULL)
  AND (status = 'PENDING' OR "resolvedAt" IS NOT NULL));
ALTER TABLE "BookReview" ADD CONSTRAINT "BookReview_values_check" CHECK (
  length(trim(title)) BETWEEN 1 AND 120 AND length(trim(body)) BETWEEN 1 AND 12000
  AND revision > 0 AND (NOT published OR (length(trim(body)) >= 80 AND "publishedAt" IS NOT NULL)));
ALTER TABLE "BookReviewReport" ADD CONSTRAINT "BookReviewReport_values_check" CHECK (
  status IN ('OPEN','ACTIONED','DISMISSED') AND length(trim(reason)) BETWEEN 5 AND 1000
  AND (status = 'OPEN' OR "resolvedAt" IS NOT NULL));
ALTER TABLE "BookProviderCache" ADD CONSTRAINT "BookProviderCache_values_check" CHECK (
  key ~ '^[0-9a-f]{64}$' AND "staleUntil" >= "freshUntil");

-- Extend the scoped worker export without granting access to personal book tables.
ALTER FUNCTION taleshelf_transfer_export(uuid) RENAME TO taleshelf_transfer_export_before_books;
CREATE FUNCTION taleshelf_transfer_export(job_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE result jsonb; owner_id uuid; rows jsonb;
BEGIN
  result := public.taleshelf_transfer_export_before_books(job_id);
  SELECT "userId" INTO STRICT owner_id FROM public."DataTransfer" WHERE id = job_id;
  SELECT coalesce(jsonb_agg(to_jsonb(e)), '[]') INTO rows FROM public."BookEntry" e WHERE "userId" = owner_id;
  result := result || jsonb_build_object('BookEntry', rows);
  SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') INTO rows FROM public."BookReview" r WHERE "authorId" = owner_id;
  result := result || jsonb_build_object('BookReview', rows);
  SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]') INTO rows FROM public."BookContribution" c WHERE "authorId" = owner_id;
  result := result || jsonb_build_object('BookContribution', rows);
  SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]') INTO rows FROM public."BookReviewReport" r WHERE "reporterId" = owner_id;
  result := result || jsonb_build_object('BookReviewReport', rows);
  SELECT coalesce(jsonb_agg(to_jsonb(w) - 'providerData'), '[]') INTO rows FROM public."BookWork" w
    WHERE id IN (SELECT "workId" FROM public."BookEntry" WHERE "userId" = owner_id
      UNION SELECT "workId" FROM public."BookReview" WHERE "authorId" = owner_id
      UNION SELECT "workId" FROM public."BookContribution" WHERE "authorId" = owner_id);
  result := result || jsonb_build_object('BookWork', rows);
  SELECT coalesce(jsonb_agg((to_jsonb(e) - 'providerData') || jsonb_build_object('isbns',
    (SELECT coalesce(jsonb_agg(i.isbn), '[]') FROM public."BookIsbn" i WHERE i."editionId" = e.id))), '[]')
    INTO rows FROM public."BookEdition" e WHERE "workId" IN
      (SELECT "workId" FROM public."BookEntry" WHERE "userId" = owner_id
       UNION SELECT "workId" FROM public."BookReview" WHERE "authorId" = owner_id
       UNION SELECT "workId" FROM public."BookContribution" WHERE "authorId" = owner_id);
  RETURN result || jsonb_build_object('BookEdition', rows);
END $$;
REVOKE ALL ON FUNCTION taleshelf_transfer_export_before_books(uuid) FROM PUBLIC, taleshelf_app, taleshelf_worker;
REVOKE ALL ON FUNCTION taleshelf_transfer_export(uuid) FROM PUBLIC, taleshelf_app;
GRANT EXECUTE ON FUNCTION taleshelf_transfer_export(uuid) TO taleshelf_worker;
