#!/bin/sh
# Builds the production images on this machine and pushes them to the registry (GHCR).
# Production servers only pull these images; they never build. Guide: docs/DEPLOYMENT.md
#
#   sh scripts/release-images.sh 0.14.0-beta.1
#
# Requires a clean, committed working tree and a prior `docker login ghcr.io`
# with a token that may write packages. Use Compose for uncommitted local tests.
set -eu
version=${1:?Usage: sh scripts/release-images.sh <version>, e.g. 0.14.0-beta.1}
if ! printf '%s' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$'; then
  echo 'The version must look like 0.14.0 or 0.14.0-beta.1.' >&2
  exit 1
fi
prefix=${TALESHELF_IMAGE_PREFIX:-ghcr.io/cpucloudcode/taleshelf}
platform=${TALESHELF_PLATFORM:-linux/amd64}
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"
tree_status=$(git status --porcelain)
if [ -n "$tree_status" ]; then
  echo 'Commit first: released images must match a commit (git status is not clean).' >&2
  exit 1
fi
revision=$(git rev-parse HEAD)
labels="--label org.opencontainers.image.source=https://github.com/CPUCloudCode/Taleshelf
  --label org.opencontainers.image.version=$version
  --label org.opencontainers.image.revision=$revision"

# One image after the other: parallel Next.js builds exhaust Docker Desktop's memory.
for target in database migrate api worker web support-api support staff; do
  echo "== $target"
  # shellcheck disable=SC2086
  docker build --platform "$platform" --target "$target" $labels \
    -t "$prefix-$target:$version" -f infrastructure/docker/Dockerfile .
done
echo '== identity'
# shellcheck disable=SC2086
docker build --platform "$platform" $labels -t "$prefix-identity:$version" \
  -f apps/identity/Dockerfile .
echo '== gateway'
# shellcheck disable=SC2086
docker build --platform "$platform" $labels -t "$prefix-gateway:$version" \
  -f infrastructure/docker/Gateway.Dockerfile .

# GHCR can answer "denied" while it is still creating a package on its first push.
push() {
  for wait in 10 30 60; do
    docker push "$1" && return 0
    echo "Push of $1 failed, next attempt in $wait s." >&2
    sleep "$wait"
  done
  docker push "$1"
}

for target in database migrate api worker web support-api support staff identity gateway; do
  push "$prefix-$target:$version"
done
echo
echo "Released $version ($revision) to $prefix-*."
echo "Tag it: git tag -a v$version -m \"Taleshelf $version\" && git push origin v$version"
echo "Server: set TALESHELF_VERSION=$version in .env.production, then follow docs/DEPLOYMENT.md (Update)."
