#!/bin/sh
# One-time move of an existing installation from the former name "Filmary" to "Taleshelf".
# Keeps every row: renames the database, its roles, SQL functions and triggers in place (passwords
# stay valid), points accounts at the renamed Keycloak realm and records the renamed migration
# files. Everyone signs in once afterwards, because the session cookies have a new name.
#
# Order: docs/OPERATIONS.md, "Moving an installation from the former name Filmary". Stop the app
# services first, back up the database, then run this script.
# COMPOSE selects the project, e.g. COMPOSE="docker compose -p filmary-production ...".
set -eu
compose="${COMPOSE:-docker compose}"
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
psql() { $compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres "$@"; }
exists() { [ "$(psql -d postgres -Atc "SELECT count(*) FROM pg_database WHERE datname = '$1'")" = 1 ]; }

if ! exists filmary; then
  echo 'No database "filmary" found; nothing to rename.'
  exit 0
fi
if exists taleshelf; then
  echo 'A database "taleshelf" already exists next to "filmary"; nothing was changed.' >&2
  exit 1
fi
connected=$(psql -d postgres -Atc "SELECT count(*) FROM pg_stat_activity WHERE datname = 'filmary' AND usename LIKE 'filmary\_%'")
if [ "$connected" != 0 ]; then
  echo "App services are still connected ($connected connections). Stop them first; nothing was changed." >&2
  exit 1
fi

# Checksums of the (renamed) migration files, so Prisma sees them as applied unchanged.
checksums=$(
  for dir in "$root"/packages/database/prisma/migrations/*/; do
    name=$(basename "$dir")
    sum=$(sha256sum "$dir/migration.sql" | cut -d' ' -f1)
    printf "UPDATE _prisma_migrations SET checksum = '%s' WHERE migration_name = '%s' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;\n" "$sum" "$name"
  done
)

psql -d filmary <<SQL
BEGIN;
DO \$\$
DECLARE r record;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles
           WHERE rolname IN ('filmary_migrator', 'filmary_app', 'filmary_worker', 'filmary_support') LOOP
    EXECUTE format('ALTER ROLE %I RENAME TO %I', r.rolname, 'taleshelf' || substr(r.rolname, 8));
  END LOOP;
  FOR r IN SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'filmary\_%' LOOP
    EXECUTE format('ALTER FUNCTION %s RENAME TO %I', r.oid::regprocedure, 'taleshelf' || substr(r.proname, 8));
  END LOOP;
  -- Function bodies call each other by name: rewrite them in place (same function, owner and grants).
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prosrc ~* 'filmary' LOOP
    EXECUTE replace(replace(replace(pg_get_functiondef(r.oid),
      'filmary', 'taleshelf'), 'Filmary', 'Taleshelf'), 'FILMARY', 'TALESHELF');
  END LOOP;
  FOR r IN SELECT tgrelid::regclass AS tbl, tgname FROM pg_trigger
           WHERE NOT tgisinternal AND tgname LIKE 'filmary\_%' LOOP
    EXECUTE format('ALTER TRIGGER %I ON %s RENAME TO %I', r.tgname, r.tbl, 'taleshelf' || substr(r.tgname, 8));
  END LOOP;
  -- Sync settings name the winning side; the app's own side is now called TALESHELF.
  CREATE TEMP TABLE renamed_checks ON COMMIT DROP AS
    SELECT conrelid::regclass AS tbl, conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint WHERE contype = 'c' AND pg_get_constraintdef(oid) LIKE '%''FILMARY''%';
  FOR r IN SELECT * FROM renamed_checks LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
  UPDATE "TmdbConnection" SET "initialPolicy" = 'TALESHELF' WHERE "initialPolicy" = 'FILMARY';
  UPDATE "TmdbConnection" SET "conflictPolicy" = 'TALESHELF' WHERE "conflictPolicy" = 'FILMARY';
  UPDATE "TraktConnection" SET "initialPolicy" = 'TALESHELF' WHERE "initialPolicy" = 'FILMARY';
  UPDATE "TraktConnection" SET "conflictPolicy" = 'TALESHELF' WHERE "conflictPolicy" = 'FILMARY';
  UPDATE "HardcoverConnection" SET "conflictPolicy" = 'TALESHELF' WHERE "conflictPolicy" = 'FILMARY';
  FOR r IN SELECT * FROM renamed_checks LOOP
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', r.tbl, r.conname, replace(r.def, 'FILMARY', 'TALESHELF'));
  END LOOP;
END
\$\$;
UPDATE "DataTransfer" SET options = jsonb_set(options::jsonb, '{source}', '"taleshelf"')
  WHERE options->>'source' = 'filmary';
-- Texts that the migrations created with the former name.
UPDATE "RoadmapItem" SET title = replace(title, 'Filmary', 'Taleshelf'), body = replace(body, 'Filmary', 'Taleshelf')
  WHERE title LIKE '%Filmary%' OR body LIKE '%Filmary%';
UPDATE "Community" SET name = replace(name, 'Filmary', 'Taleshelf'), description = replace(description, 'Filmary', 'Taleshelf')
  WHERE official AND (name LIKE '%Filmary%' OR description LIKE '%Filmary%');
-- Accounts are matched by issuer and subject. Without this the next sign-in creates an empty account.
UPDATE "User" SET issuer = regexp_replace(issuer, '/realms/filmary\$', '/realms/taleshelf')
  WHERE issuer ~ '/realms/filmary\$';
UPDATE _prisma_migrations SET migration_name = '202611090102_taleshelf_popularity'
  WHERE migration_name = '202611090102_filmary_popularity';
$checksums
COMMIT;
SQL

psql -d postgres <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'filmary' AND pid <> pg_backend_pid();
ALTER DATABASE filmary RENAME TO taleshelf;
SQL

# Background queues were renamed (the worker recreates their jobs on start); support sessions too.
$compose exec -T redis sh -c 'export REDISCLI_AUTH="$REDIS_PASSWORD";
  for pattern in "bull:filmary-*" "filmary-support:*"; do
    redis-cli --scan --pattern "$pattern" | xargs -r redis-cli del
  done' >/dev/null

echo 'Database renamed to "taleshelf" with all data.'
