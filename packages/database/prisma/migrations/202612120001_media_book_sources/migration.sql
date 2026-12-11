-- "Based on": films and series link the books they adapt; changes go through book proposals.
CREATE TABLE "MediaBookSource" (
    "mediaId" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaBookSource_pkey" PRIMARY KEY ("mediaId", "workId")
);

CREATE INDEX "MediaBookSource_workId_idx" ON "MediaBookSource"("workId");

ALTER TABLE "MediaBookSource" ADD CONSTRAINT "MediaBookSource_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaBookSource" ADD CONSTRAINT "MediaBookSource_workId_fkey" FOREIGN KEY ("workId") REFERENCES "BookWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Proposals about a film or series.
ALTER TABLE "BookContribution" ADD COLUMN "mediaId" UUID;

CREATE INDEX "BookContribution_mediaId_status_resolvedAt_idx" ON "BookContribution"("mediaId", "status", "resolvedAt");

ALTER TABLE "BookContribution" ADD CONSTRAINT "BookContribution_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;
