#!/bin/sh
# Source a psql password file through libpq or a mounted single-password secret.
set -eu
umask 022
export PGCONNECT_TIMEOUT=3
export PGPASSWORD="$(cat /run/secrets/postgres_metrics_password)"
while :; do
  tmp=$(mktemp /metrics/.postgres.XXXXXX)
  if timeout 8 psql --no-psqlrc --no-password --quiet --tuples-only --no-align \
    --file /config/postgres-metrics.sql >"$tmp" 2>/dev/null; then
    printf 'cms_postgres_up 1\n' >>"$tmp"
  else
    printf 'cms_postgres_up 0\n' >"$tmp"
  fi
  printf 'cms_postgres_sample_timestamp_seconds %s\n' "$(date +%s)" >>"$tmp"
  chmod 0644 "$tmp"
  mv -f "$tmp" /metrics/postgres.prom
  sleep 30
done
