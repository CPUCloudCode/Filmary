-- AlterTable
ALTER TABLE "User" ADD COLUMN     "staffRoles" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "StaffOwner" (
    "id" TEXT NOT NULL DEFAULT 'owner',
    "userId" UUID NOT NULL,

    CONSTRAINT "StaffOwner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicket" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "kind" VARCHAR(16) NOT NULL DEFAULT 'SUPPORT',
    "category" VARCHAR(24) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(10000) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    "priority" VARCHAR(8) NOT NULL DEFAULT 'NORMAL',
    "version" INTEGER NOT NULL DEFAULT 0,
    "requesterId" UUID,
    "assigneeId" UUID,
    "targetKind" VARCHAR(24),
    "targetId" UUID,
    "sourceKey" VARCHAR(96),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportMessage" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "authorId" UUID,
    "body" VARCHAR(10000) NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportWatcher" (
    "ticketId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "SupportWatcher_pkey" PRIMARY KEY ("ticketId","userId")
);

-- CreateTable
CREATE TABLE "SupportEvent" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "actorId" UUID,
    "action" VARCHAR(1000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAudit" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" VARCHAR(100) NOT NULL,
    "target" VARCHAR(100) NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImprovementIdea" (
    "id" UUID NOT NULL,
    "authorId" UUID,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(10000) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'REVIEW',
    "response" VARCHAR(3000) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 0,
    "acceptedAt" TIMESTAMPTZ(3),
    "hiddenAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ImprovementIdea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImprovementVote" (
    "ideaId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "ImprovementVote_pkey" PRIMARY KEY ("ideaId","userId")
);

-- CreateTable
CREATE TABLE "ImprovementComment" (
    "id" UUID NOT NULL,
    "ideaId" UUID NOT NULL,
    "authorId" UUID,
    "body" VARCHAR(3000) NOT NULL,
    "hiddenAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImprovementComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportFaq" (
    "id" UUID NOT NULL,
    "question" VARCHAR(200) NOT NULL,
    "answer" VARCHAR(10000) NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupportFaq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapItem" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(5000) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'REVIEW',
    "position" INTEGER NOT NULL DEFAULT 0,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "ideaId" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RoadmapItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffOwner_userId_key" ON "StaffOwner"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SupportTicket_number_key" ON "SupportTicket"("number");

-- CreateIndex
CREATE UNIQUE INDEX "SupportTicket_sourceKey_key" ON "SupportTicket"("sourceKey");

-- CreateIndex
CREATE INDEX "SupportTicket_kind_status_updatedAt_idx" ON "SupportTicket"("kind", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "SupportTicket_requesterId_updatedAt_idx" ON "SupportTicket"("requesterId", "updatedAt");

-- CreateIndex
CREATE INDEX "SupportTicket_assigneeId_status_idx" ON "SupportTicket"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "SupportTicket_targetKind_targetId_idx" ON "SupportTicket"("targetKind", "targetId");

-- CreateIndex
CREATE INDEX "SupportMessage_ticketId_createdAt_idx" ON "SupportMessage"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "SupportWatcher_userId_idx" ON "SupportWatcher"("userId");

-- CreateIndex
CREATE INDEX "SupportEvent_ticketId_createdAt_idx" ON "SupportEvent"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "StaffAudit_createdAt_idx" ON "StaffAudit"("createdAt");

-- CreateIndex
CREATE INDEX "ImprovementIdea_createdAt_idx" ON "ImprovementIdea"("createdAt");

-- CreateIndex
CREATE INDEX "ImprovementIdea_authorId_acceptedAt_idx" ON "ImprovementIdea"("authorId", "acceptedAt");

-- CreateIndex
CREATE INDEX "ImprovementVote_userId_idx" ON "ImprovementVote"("userId");

-- CreateIndex
CREATE INDEX "ImprovementComment_ideaId_createdAt_idx" ON "ImprovementComment"("ideaId", "createdAt");

-- CreateIndex
CREATE INDEX "SupportFaq_published_position_idx" ON "SupportFaq"("published", "position");

-- CreateIndex
CREATE INDEX "RoadmapItem_published_position_idx" ON "RoadmapItem"("published", "position");

-- AddForeignKey
ALTER TABLE "StaffOwner" ADD CONSTRAINT "StaffOwner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportWatcher" ADD CONSTRAINT "SupportWatcher_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportWatcher" ADD CONSTRAINT "SupportWatcher_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportEvent" ADD CONSTRAINT "SupportEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportEvent" ADD CONSTRAINT "SupportEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAudit" ADD CONSTRAINT "StaffAudit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImprovementIdea" ADD CONSTRAINT "ImprovementIdea_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImprovementVote" ADD CONSTRAINT "ImprovementVote_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "ImprovementIdea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImprovementVote" ADD CONSTRAINT "ImprovementVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImprovementComment" ADD CONSTRAINT "ImprovementComment_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "ImprovementIdea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImprovementComment" ADD CONSTRAINT "ImprovementComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapItem" ADD CONSTRAINT "RoadmapItem_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "ImprovementIdea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StaffOwner" ADD CONSTRAINT "StaffOwner_singleton" CHECK (id = 'owner');
ALTER TABLE "User" ALTER COLUMN "staffRoles" SET NOT NULL;
ALTER TABLE "User" ADD CONSTRAINT "User_staffRoles_valid" CHECK ("staffRoles" <@ ARRAY['ADMIN','DEVELOPER','SUPPORT','MODERATOR','COMMUNITY_EXPERT','EDITOR']::text[]);
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_kind_valid" CHECK (kind IN ('SUPPORT','REPORT'));
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_status_valid" CHECK (status IN ('OPEN','TRIAGED','IN_PROGRESS','WAITING','RESOLVED','CLOSED'));
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_priority_valid" CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT'));
ALTER TABLE "ImprovementVote" ADD CONSTRAINT "ImprovementVote_value_valid" CHECK (value IN (-1,1));
ALTER TABLE "ImprovementIdea" ADD CONSTRAINT "ImprovementIdea_status_valid" CHECK (status IN ('REVIEW','ACCEPTED','DEVELOPING','LIVE','DECLINED'));
ALTER TABLE "RoadmapItem" ADD CONSTRAINT "RoadmapItem_status_valid" CHECK (status IN ('REVIEW','ACCEPTED','DEVELOPING','LIVE','DECLINED'));

-- The operator provisions the singleton explicitly using the verified IdP identity.
REVOKE UPDATE, DELETE ON "StaffOwner" FROM taleshelf_app;
REVOKE UPDATE, DELETE ON "StaffAudit", "SupportEvent" FROM taleshelf_app;

-- Established report endpoints and moderation queues stay in sync in the same transaction.
CREATE FUNCTION taleshelf_sync_support_report() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_kind text; target_id uuid; source_key text;
BEGIN
  IF TG_TABLE_NAME = 'CommunityReport' THEN
    target_kind := CASE WHEN NEW."commentId" IS NULL THEN 'COMMUNITY_POST' ELSE 'COMMUNITY_COMMENT' END;
    target_id := coalesce(NEW."commentId",NEW."postId");
    source_key := 'community:' || NEW.id;
  ELSE
    target_kind := CASE WHEN NEW."commentId" IS NULL THEN 'REVIEW' ELSE 'REVIEW_COMMENT' END;
    target_id := coalesce(NEW."commentId",NEW."reviewId");
    source_key := 'review:' || NEW.id;
  END IF;
  INSERT INTO "SupportTicket" (id,kind,category,title,body,status,"requesterId","targetKind","targetId","sourceKey","createdAt","updatedAt")
  VALUES (gen_random_uuid(),'REPORT',target_kind,'Meldung · ' || target_kind,NEW.reason,
    CASE WHEN NEW.status='OPEN' THEN 'OPEN' ELSE 'RESOLVED' END, NEW."reporterId",target_kind,target_id,source_key,NEW."createdAt",now())
  ON CONFLICT ("sourceKey") DO UPDATE SET body=EXCLUDED.body,
    status=CASE WHEN NEW.status<>'OPEN' THEN 'RESOLVED' WHEN TG_OP='UPDATE' AND OLD.status<>'OPEN' THEN 'OPEN' ELSE "SupportTicket".status END,
    "updatedAt"=now(),version="SupportTicket".version+1;
  RETURN NEW;
END $$;
CREATE TRIGGER community_support_report AFTER INSERT OR UPDATE OF reason,status ON "CommunityReport" FOR EACH ROW EXECUTE FUNCTION taleshelf_sync_support_report();
CREATE TRIGGER review_support_report AFTER INSERT OR UPDATE OF reason,status ON "ReviewReport" FOR EACH ROW EXECUTE FUNCTION taleshelf_sync_support_report();
INSERT INTO "SupportTicket" (id,kind,category,title,body,status,"requesterId","targetKind","targetId","sourceKey","createdAt","updatedAt")
SELECT gen_random_uuid(),'REPORT','COMMUNITY','Community-Meldung',reason,CASE WHEN status='OPEN' THEN 'OPEN' ELSE 'RESOLVED' END,"reporterId",
  CASE WHEN "commentId" IS NULL THEN 'COMMUNITY_POST' ELSE 'COMMUNITY_COMMENT' END,coalesce("commentId","postId"),'community:'||id,"createdAt",now() FROM "CommunityReport";
INSERT INTO "SupportTicket" (id,kind,category,title,body,status,"requesterId","targetKind","targetId","sourceKey","createdAt","updatedAt")
SELECT gen_random_uuid(),'REPORT','REVIEW','Review-Meldung',reason,CASE WHEN status='OPEN' THEN 'OPEN' ELSE 'RESOLVED' END,"reporterId",
  CASE WHEN "commentId" IS NULL THEN 'REVIEW' ELSE 'REVIEW_COMMENT' END,coalesce("commentId","reviewId"),'review:'||id,"createdAt",now() FROM "ReviewReport";

-- Move the previously code-only future plans into editable records. No delivery dates implied.
INSERT INTO "RoadmapItem" (id,title,body,status,position,published,"updatedAt") VALUES
  (gen_random_uuid(),'Watch-Kalender','Kommende Folgen deiner Serien als Tagesübersicht mit gebündelter Erinnerung.','ACCEPTED',10,true,now()),
  (gen_random_uuid(),'Erklärbare Empfehlungen','Vorschläge mit nachvollziehbaren Gründen, ohne KI-Pflicht.','REVIEW',20,true,now()),
  (gen_random_uuid(),'Jahresrückblick','Dein Jahr in Filmen und Serien.','REVIEW',30,true,now()),
  (gen_random_uuid(),'Gemeinsam schauen','Geteilte Watchlists und Watch-Abende mit Abstimmung.','REVIEW',40,true,now()),
  (gen_random_uuid(),'Spoiler-Schutz nach Fortschritt','Inhalte nach deiner zuletzt gesehenen Folge ausblenden.','REVIEW',50,true,now()),
  (gen_random_uuid(),'Trakt-Import','Verlauf und Listen von Trakt übernehmen.','REVIEW',60,true,now()),
  (gen_random_uuid(),'Besser organisieren','Prioritäten, Wiedervorlagen, Tags und Mehrfachbearbeitung.','REVIEW',70,true,now()),
  (gen_random_uuid(),'Offline-App','Taleshelf als installierbare App, auch unterwegs.','REVIEW',80,true,now()),
  (gen_random_uuid(),'Weitere Medien','Zum Beispiel Bücher – getrennt von Filmen und Serien.','REVIEW',90,true,now());
