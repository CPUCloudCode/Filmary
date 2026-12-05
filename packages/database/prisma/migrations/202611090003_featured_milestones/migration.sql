-- Up to three pinned milestone categories next to the name, in display order. Each always shows
-- the best tier earned in that category; without a choice the latest badge stays automatic.
ALTER TABLE "User" ADD COLUMN "featuredMilestones" VARCHAR(24)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(24)[];
ALTER TABLE "User" ADD CONSTRAINT "User_featuredMilestones_max" CHECK (cardinality("featuredMilestones") <= 3);
