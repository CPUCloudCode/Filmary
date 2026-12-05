#!/bin/sh
# One-time move of an existing installation from the former name "Reelio" to "Filmary".
# Keeps every row: renames the database, its roles and SQL functions in place, points accounts at
# the renamed Keycloak realm and records the renamed migration files. Accounts only sign in again.
#
# Order (see docs/OPERATIONS.md): stop the app services, run this script, run
# scripts/rename-identity-to-filmary.mjs, then start the stack with the new images.
# COMPOSE selects the project, e.g. COMPOSE="docker compose -p filmary-production ...".
set -eu
compose="${COMPOSE:-docker compose}"
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
psql() { $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres "$@"; }

if [ "$(psql -d postgres -Atc "SELECT count(*) FROM pg_database WHERE datname = 'reelio'")" = 0 ]; then
  echo 'No database "reelio" found; nothing to rename.'
  exit 0
fi

# Checksums of the (renamed) migration files, so Prisma sees them as applied unchanged.
checksums=$(
  for dir in "$root"/packages/database/prisma/migrations/*/; do
    name=$(basename "$dir")
    sum=$(sha256sum "$dir/migration.sql" | cut -d' ' -f1)
    printf "UPDATE _prisma_migrations SET checksum = '%s' WHERE migration_name = '%s' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;\n" "$sum" "$name"
  done
)

psql -d reelio <<SQL
BEGIN;
DO \$\$
DECLARE r record;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('reelio_migrator', 'reelio_app', 'reelio_worker') LOOP
    EXECUTE format('ALTER ROLE %I RENAME TO %I', r.rolname, 'filmary' || substr(r.rolname, 7));
  END LOOP;
  FOR r IN SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'reelio\_%' LOOP
    EXECUTE format('ALTER FUNCTION %s RENAME TO %I', r.oid::regprocedure, 'filmary' || substr(r.proname, 7));
  END LOOP;
  -- Function bodies call each other by name: rewrite them in place (same function, owner and grants).
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prosrc ~* 'reelio' LOOP
    EXECUTE replace(replace(pg_get_functiondef(r.oid), 'reelio', 'filmary'), 'Reelio', 'Filmary');
  END LOOP;
END
\$\$;
UPDATE "User" SET issuer = regexp_replace(issuer, '/realms/reelio\$', '/realms/filmary')
  WHERE issuer ~ '/realms/reelio\$';
UPDATE _prisma_migrations SET migration_name = '202611090102_filmary_popularity'
  WHERE migration_name = '202611090102_reelio_popularity';
$checksums
COMMIT;
SQL

psql -d postgres <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'reelio' AND pid <> pg_backend_pid();
ALTER DATABASE reelio RENAME TO filmary;
SQL

# Background queues were renamed; their jobs are recreated by the worker on start.
$compose exec -T redis sh -c 'export REDISCLI_AUTH="$REDIS_PASSWORD";
  redis-cli --scan --pattern "bull:reelio-*" | xargs -r redis-cli del' >/dev/null

echo 'Database renamed to "filmary" with all data. Next: scripts/rename-identity-to-filmary.mjs'
