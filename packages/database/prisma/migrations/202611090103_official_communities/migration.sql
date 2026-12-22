-- Official communities created by Taleshelf, so everyone can post without founding one first.
-- Names and descriptions are translated in the app; existing communities are left untouched.
ALTER TABLE "Community" ADD COLUMN "official" BOOLEAN NOT NULL DEFAULT false;

INSERT INTO "Community" ("id", "slug", "name", "description", "accent", "official", "updatedAt")
VALUES
  (gen_random_uuid(), 'general', 'General', 'Everything about films and series.', 'violet', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'recommendations', 'Recommendations', 'What should I watch next?', 'green', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'news', 'News & Trailers', 'Releases, trailers and announcements.', 'blue', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'theories', 'Theories & Spoilers', 'Fan theories and spoiler talk.', 'red', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'feedback', 'Taleshelf Feedback', 'Ideas, bugs and wishes for Taleshelf.', 'amber', true, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;
