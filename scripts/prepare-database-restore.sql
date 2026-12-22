-- Only for a new isolated restore database, after init-db.sh and before pg_restore.
-- Explicit opt-in: psql -v ON_ERROR_STOP=1 -v isolated_restore=1 ... < this-file.sql
\if :{?isolated_restore}
\else
  \echo 'Refusing: confirm the isolated restore target with -v isolated_restore=1.'
  \quit 3
\endif
\if :isolated_restore
\else
  \echo 'Refusing: isolated_restore must be true.'
  \quit 3
\endif

-- A dump grants each existing object's saved ACL. It need not revoke extra
-- privileges inherited from a fresh install's defaults when recreating tables.
-- The dump restores the original default ACLs after restoring the object ACLs.
ALTER DEFAULT PRIVILEGES FOR ROLE taleshelf_migrator IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM taleshelf_app;
ALTER DEFAULT PRIVILEGES FOR ROLE taleshelf_migrator IN SCHEMA public
  REVOKE USAGE, SELECT ON SEQUENCES FROM taleshelf_app;
