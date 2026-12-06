#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v migrator_password="$MIGRATOR_DB_PASSWORD" -v app_password="$APP_DB_PASSWORD" -v worker_password="$WORKER_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE filmary_migrator LOGIN PASSWORD %L', :'migrator_password') \gexec
SELECT format('CREATE ROLE filmary_app LOGIN PASSWORD %L', :'app_password') \gexec
SELECT format('CREATE ROLE filmary_worker LOGIN PASSWORD %L', :'worker_password') \gexec
CREATE ROLE filmary_support NOLOGIN;
GRANT CREATE ON DATABASE filmary TO filmary_migrator;
ALTER SCHEMA public OWNER TO filmary_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO filmary_app, filmary_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE filmary_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO filmary_app;
ALTER DEFAULT PRIVILEGES FOR ROLE filmary_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO filmary_app;
SQL
