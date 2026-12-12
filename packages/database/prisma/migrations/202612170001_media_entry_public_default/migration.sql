-- New film and series entries are public by default, like book entries. The profile visibility
-- and the library privacy setting still restrict who can see them; existing entries keep theirs.
ALTER TABLE "UserMediaEntry" ALTER COLUMN "visibility" SET DEFAULT 'PUBLIC';
