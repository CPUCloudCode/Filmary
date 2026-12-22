CREATE TABLE "BookWorkRedirect" (
  "id" UUID PRIMARY KEY,
  "targetId" UUID NOT NULL REFERENCES "BookWork"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "title" VARCHAR(500) NOT NULL,
  "snapshot" JSONB NOT NULL,
  "reason" VARCHAR(1000) NOT NULL
);
CREATE INDEX "BookWorkRedirect_targetId_idx" ON "BookWorkRedirect"("targetId");
GRANT SELECT, INSERT, UPDATE ON "BookWorkRedirect" TO taleshelf_app;
