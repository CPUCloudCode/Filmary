-- Runs after migrations with the database administrator. Secrets come from the process
-- environment. The support API only receives the resulting restricted login.
\getenv support_password SUPPORT_DB_PASSWORD
BEGIN;
SET LOCAL log_min_error_statement = 'panic';
SELECT pg_advisory_xact_lock(hashtext('taleshelf_support_db_access')) \gset
SELECT 'CREATE ROLE taleshelf_support NOLOGIN'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'taleshelf_support') \gexec
ALTER ROLE taleshelf_support LOGIN PASSWORD :'support_password';
GRANT USAGE ON SCHEMA public TO taleshelf_support;

GRANT SELECT ON "User" TO taleshelf_support;
GRANT UPDATE ("displayName", "bio", "email", "locale", "staffRealmRoles", "updatedAt")
  ON "User" TO taleshelf_support;
GRANT SELECT, DELETE ON "UserImage" TO taleshelf_support;
GRANT SELECT, INSERT ON "AuditEvent", "StaffAudit", "SupportEvent" TO taleshelf_support;
GRANT SELECT ON "StaffOwner", "BookContribution", "PublicListProposal", "BookWork", "BookAuthor", "Community",
  "Block", "Friendship" TO taleshelf_support;
GRANT SELECT, INSERT, UPDATE ON "SupportTicket", "UserSanction" TO taleshelf_support;
GRANT USAGE ON SEQUENCE "SupportTicket_number_seq" TO taleshelf_support;
GRANT SELECT, INSERT ON "SupportMessage" TO taleshelf_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportAttachment" TO taleshelf_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportWatcher", "SupportFaq", "RoadmapItem" TO taleshelf_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportFaqCategory", "SupportFaqTranslation",
  "StaffDeletionVote" TO taleshelf_support;
GRANT SELECT, INSERT, UPDATE ON "StaffDeletionRequest" TO taleshelf_support;
GRANT SELECT, INSERT, UPDATE ON "ImprovementIdea", "ImprovementComment" TO taleshelf_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "ImprovementVote" TO taleshelf_support;
GRANT SELECT ON "CommunityPost", "CommunityComment", "CommunityReport",
  "Review", "ReviewComment", "ReviewReport", "PersonRating", "ShelfItem" TO taleshelf_support;
GRANT UPDATE ("removedAt", "pinnedAt") ON "CommunityPost" TO taleshelf_support;
GRANT UPDATE ("removedAt") ON "CommunityComment" TO taleshelf_support;
GRANT UPDATE ("postCount", "updatedAt") ON "Community" TO taleshelf_support;
GRANT INSERT, SELECT ("id") ON "CommunityModLog" TO taleshelf_support;
GRANT UPDATE ("hiddenAt", "updatedAt") ON "Review", "ReviewComment", "PersonRating", "ShelfItem"
  TO taleshelf_support;
GRANT UPDATE ("status", "resolvedAt") ON "CommunityReport", "ReviewReport" TO taleshelf_support;
-- The staff overview only counts open requests; names, reasons and addresses stay out of reach.
GRANT SELECT ("id", "status", "method", "emailVerifiedAt")
  ON "VerificationRequest" TO taleshelf_support;
COMMIT;
