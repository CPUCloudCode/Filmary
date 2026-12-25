-- Optional tags of published lists, for filtering. They are ids from the fixed vocabulary in the
-- contracts, which the app translates; the API only stores known ones.
ALTER TABLE "PublicList" ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "PublicList_tags_check" CHECK (cardinality("tags") <= 5);
ALTER TABLE "PublicListProposal" ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "PublicListProposal_tags_check" CHECK (cardinality("tags") <= 5);
CREATE INDEX "PublicList_tags_idx" ON "PublicList" USING GIN ("tags");
