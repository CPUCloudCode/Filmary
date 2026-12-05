-- "CHANGES_REQUESTED" (17 characters) does not fit the former VARCHAR(16).
ALTER TABLE "BookContribution" ALTER COLUMN "status" TYPE VARCHAR(20);
