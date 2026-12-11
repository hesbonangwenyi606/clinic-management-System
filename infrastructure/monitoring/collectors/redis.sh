#!/bin/sh
set -eu
umask 022
export REDISCLI_AUTH="$(cat /run/secrets/redis_metrics_password)"
while :; do
  tmp=$(mktemp /metrics/.redis.XXXXXX)
  if info=$(timeout 5 redis-cli --raw --no-auth-warning -h redis --user cms_monitor INFO 2>/dev/null) &&
    printf '%s\n' "$info" | grep -q '^uptime_in_seconds:'; then
    printf '%s\n' "$info" | awk -F: '
      BEGIN {
        split("uptime_in_seconds connected_clients rejected_connections evicted_keys expired_keys used_memory maxmemory aof_enabled", keys, " ")
        for (i in keys) allow[keys[i]] = 1
      }
      { sub(/\r$/, "", $2) }
      ($1 in allow) && $2 ~ /^[0-9]+$/ { print "cms_redis_" $1, $2 }
      $1 == "aof_last_write_status" { print "cms_redis_aof_write_ok", ($2 == "ok" ? 1 : 0) }
    ' >"$tmp"
    printf 'cms_redis_up 1\n' >>"$tmp"
  else
    printf 'cms_redis_up 0\n' >"$tmp"
  fi
  printf 'cms_redis_sample_timestamp_seconds %s\n' "$(date +%s)" >>"$tmp"
  chmod 0644 "$tmp"
  mv -f "$tmp" /metrics/redis.prom
  sleep 30
done
