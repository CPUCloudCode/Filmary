#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v migrator_password="$MIGRATOR_DB_PASSWORD" -v app_password="$APP_DB_PASSWORD" -v worker_password="$WORKER_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE taleshelf_migrator LOGIN PASSWORD %L', :'migrator_password') \gexec
SELECT format('CREATE ROLE taleshelf_app LOGIN PASSWORD %L', :'app_password') \gexec
SELECT format('CREATE ROLE taleshelf_worker LOGIN PASSWORD %L', :'worker_password') \gexec
CREATE ROLE taleshelf_support NOLOGIN;
GRANT CREATE ON DATABASE taleshelf TO taleshelf_migrator;
ALTER SCHEMA public OWNER TO taleshelf_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO taleshelf_app, taleshelf_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE taleshelf_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO taleshelf_app;
ALTER DEFAULT PRIVILEGES FOR ROLE taleshelf_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO taleshelf_app;
SQL
