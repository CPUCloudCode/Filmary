#!/bin/sh
# One-time move of an installation from the Compose project "filmary" to "taleshelf".
# Compose names volumes after the project, so the new project would start empty: this copies every
# data volume of the old project into the volume name the new project expects. The old volumes stay
# untouched as a backup; remove them by hand once the new stack runs.
#
# Database, roles, Keycloak realm and client ids keep their names (see docs/OPERATIONS.md), so
# nothing inside the data changes and every session stays valid.
#
#   local:      sh scripts/rename-volumes-to-taleshelf.sh
#   production: sh scripts/rename-volumes-to-taleshelf.sh filmary-production taleshelf-production
#
# Order: stop the old project (`docker compose -p <old> down`, volumes stay), run this script, then
# start the new project as usual.
set -eu
old=${1:-filmary}
new=${2:-taleshelf}
[ "$old" != "$new" ] || { echo 'Old and new project are the same.' >&2; exit 1; }

if [ -n "$(docker ps -q --filter "label=com.docker.compose.project=$old")" ]; then
  echo "Containers of \"$old\" are still running. Stop them first: docker compose -p $old down" >&2
  exit 1
fi

copied=0
for volume in postgres-data identity-data redis-data caddy-data caddy-config; do
  from="${old}_${volume}"
  to="${new}_${volume}"
  docker volume inspect "$from" >/dev/null 2>&1 || continue
  if docker volume inspect "$to" >/dev/null 2>&1; then
    echo "Skipped $to: it exists already."
    continue
  fi
  # Labels as Compose sets them, so the new project adopts the volume without a warning.
  docker volume create \
    --label "com.docker.compose.project=$new" \
    --label "com.docker.compose.volume=$volume" \
    "$to" >/dev/null
  docker run --rm --network none -v "$from:/from:ro" -v "$to:/to" alpine:3 \
    sh -c 'cp -a /from/. /to/'
  echo "Copied $from -> $to"
  copied=$((copied + 1))
done

echo "$copied volume(s) copied. Next: start \"$new\" (docker compose up -d --wait)."
