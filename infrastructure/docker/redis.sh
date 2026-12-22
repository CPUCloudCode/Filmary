#!/bin/sh
set -eu
umask 077

if [ "$REDIS_PASSWORD" = "$SUPPORT_REDIS_PASSWORD" ]; then
  echo 'Redis service passwords must be independent.' >&2
  exit 1
fi

main_hash=$(printf '%s' "$REDIS_PASSWORD" | sha256sum | cut -d ' ' -f 1)
support_hash=$(printf '%s' "$SUPPORT_REDIS_PASSWORD" | sha256sum | cut -d ' ' -f 1)
printf '%s\n' \
  "user default on #$main_hash ~* &* +@all" \
  "user support on #$support_hash ~taleshelf-support:* -@all +ping +info +client|setinfo +get +getdel +set +expire +del +sadd +srem +smembers +eval +multi +exec +discard +incr +hset +hgetall +hdel" \
  > /tmp/taleshelf-redis.acl

exec redis-server --appendonly yes --appendfsync everysec --maxmemory "$REDIS_MAXMEMORY" \
  --maxmemory-policy noeviction --aclfile /tmp/taleshelf-redis.acl
