-- Runs after migrations with the database administrator. Secrets come from the process
-- environment. The support API only receives the resulting restricted login.
\getenv support_password SUPPORT_DB_PASSWORD
BEGIN;
SET LOCAL log_min_error_statement = 'panic';
SELECT pg_advisory_xact_lock(hashtext('filmary_support_db_access')) \gset
SELECT 'CREATE ROLE filmary_support NOLOGIN'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'filmary_support') \gexec
ALTER ROLE filmary_support LOGIN PASSWORD :'support_password';
GRANT USAGE ON SCHEMA public TO filmary_support;

GRANT SELECT ON "User" TO filmary_support;
GRANT UPDATE ("displayName", "bio", "email", "locale", "staffRealmRoles", "updatedAt")
  ON "User" TO filmary_support;
GRANT SELECT, DELETE ON "UserImage" TO filmary_support;
GRANT SELECT, INSERT ON "AuditEvent", "StaffAudit", "SupportEvent" TO filmary_support;
GRANT SELECT ON "StaffOwner", "BookContribution", "BookWork", "BookAuthor", "Community",
  "Block", "Friendship" TO filmary_support;
GRANT SELECT, INSERT, UPDATE ON "SupportTicket", "UserSanction" TO filmary_support;
GRANT USAGE ON SEQUENCE "SupportTicket_number_seq" TO filmary_support;
GRANT SELECT, INSERT ON "SupportMessage" TO filmary_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportAttachment" TO filmary_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportWatcher", "SupportFaq", "RoadmapItem" TO filmary_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportFaqCategory", "SupportFaqTranslation",
  "StaffDeletionVote" TO filmary_support;
GRANT SELECT, INSERT, UPDATE ON "StaffDeletionRequest" TO filmary_support;
GRANT SELECT, INSERT, UPDATE ON "ImprovementIdea", "ImprovementComment" TO filmary_support;
GRANT SELECT, INSERT, UPDATE, DELETE ON "ImprovementVote" TO filmary_support;
GRANT SELECT ON "CommunityPost", "CommunityComment", "CommunityReport",
  "Review", "ReviewComment", "ReviewReport", "PersonRating" TO filmary_support;
GRANT UPDATE ("removedAt", "pinnedAt") ON "CommunityPost" TO filmary_support;
GRANT UPDATE ("removedAt") ON "CommunityComment" TO filmary_support;
GRANT UPDATE ("postCount", "updatedAt") ON "Community" TO filmary_support;
GRANT INSERT, SELECT ("id") ON "CommunityModLog" TO filmary_support;
GRANT UPDATE ("hiddenAt", "updatedAt") ON "Review", "ReviewComment", "PersonRating" TO filmary_support;
GRANT UPDATE ("status", "resolvedAt") ON "CommunityReport", "ReviewReport" TO filmary_support;
COMMIT;
