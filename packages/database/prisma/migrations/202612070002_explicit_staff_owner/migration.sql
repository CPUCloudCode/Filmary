BEGIN;

-- Reconcile only the known pre-publication revision of this migration. Its schema is identical.
UPDATE "_prisma_migrations"
SET checksum = '4da209e615cbb404a1449a25fdf33cd4f3af9f0e69e57ed74c89f850c926b7ba'
WHERE migration_name = '202611120003_support_staff'
  AND checksum = '0934d4d5e5feca3fdf94e2411bf3e8dab03783fd33914783b436b3fb48c6527b'
  AND finished_at IS NOT NULL AND rolled_back_at IS NULL;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "StaffOwner" FROM taleshelf_app;

COMMIT;
