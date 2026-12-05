-- 0.17: covers uploaded by the community for book proposals (cropped to 2:3 in the browser).
-- Unpublished uploads are visible to the uploader and moderators only.
CREATE TABLE "BookCoverUpload" (
  "id" UUID NOT NULL,
  "uploaderId" UUID,
  "mime" VARCHAR(20) NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookCoverUpload_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookCoverUpload_values_check" CHECK (
    "mime" IN ('image/webp','image/jpeg','image/png')
    AND "width" BETWEEN 150 AND 3000 AND "height" BETWEEN 150 AND 3000
    AND octet_length("data") <= 1500000)
);
CREATE INDEX "BookCoverUpload_uploaderId_createdAt_idx" ON "BookCoverUpload"("uploaderId", "createdAt");
ALTER TABLE "BookCoverUpload" ADD CONSTRAINT "BookCoverUpload_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
