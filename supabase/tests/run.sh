#!/usr/bin/env bash
# Applies tests/shim.sql and every migration to a FRESH local database, then runs the SQL tests
# and the concurrency script. Local only: never connects to a remote database.
#
# Env overrides:
#   PGDIR   data directory for the throw-away cluster (used only when no server answers on PGPORT)
#   PGPORT  port (default 54329)      PGHOST  host (default 127.0.0.1)
#   PF_DB   database name (default pf_test)    SKIP_CONCURRENCY=1 to skip the node script
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUPA="$(dirname "$HERE")"
ROOT="$(dirname "$SUPA")"
PGDIR="${PGDIR:-/var/tmp/pf-pg}"
export PGHOST="${PGHOST:-127.0.0.1}"
export PGPORT="${PGPORT:-54329}"
export PGUSER="${PGUSER:-postgres}"
export PGCONNECT_TIMEOUT=5
DB="${PF_DB:-pf_test}"

case "$PGHOST" in
  127.0.0.1|localhost|::1) ;;
  *) echo "refusing to run against non-local host: $PGHOST" >&2; exit 2 ;;
esac

PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
[ -n "$PGBIN" ] && export PATH="$PGBIN:$PATH"

as_pg() {  # run a command as the postgres OS user when we are root
  if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi
}

if ! pg_isready -q -h "$PGHOST" -p "$PGPORT"; then
  echo "== starting a local cluster in $PGDIR (port $PGPORT)"
  mkdir -p "$PGDIR"
  [ "$(id -u)" = 0 ] && chown postgres "$PGDIR"
  if [ ! -f "$PGDIR/data/PG_VERSION" ]; then
    as_pg initdb -D "$PGDIR/data" -U postgres --auth=trust -E UTF8 >/dev/null
  fi
  as_pg pg_ctl -D "$PGDIR/data" -l "$PGDIR/server.log" -w \
    -o "-p $PGPORT -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off -c max_connections=200 -c wal_level=logical" start >/dev/null
fi
echo "== server: $(psql -XAtc 'show server_version' postgres)"

psql -X -q -v ON_ERROR_STOP=1 postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
# roles are cluster-wide: drop the one the migration creates so every run proves it can create it
psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$HERE/shim.sql" >/dev/null

echo "== no email addresses anywhere under supabase/"
# (npm: version pins such as "npm:postgres@3.4.5" in supabase/functions are not addresses)
if grep -rEn '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+' "$SUPA" --exclude-dir=node_modules | grep -vE 'npm:[A-Za-z0-9@/._-]+@[0-9]'; then
  echo "FAIL: email address found in the files above" >&2; exit 1
fi

echo "== migrations"
for f in "$SUPA"/migrations/*.sql; do
  printf '   %s\n' "$(basename "$f")"
  PGOPTIONS="-c client_min_messages=warning" psql -X -q -v ON_ERROR_STOP=1 --single-transaction "$DB" -f "$f" >/dev/null
done

PGOPTIONS="-c client_min_messages=warning" psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$HERE/_lib.sql" >/dev/null

echo "== sql tests"
fail=0
for f in "$HERE"/[0-9]*.sql; do
  out="$(psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$f" 2>&1)" && rc=0 || rc=$?
  if [ $rc -ne 0 ]; then
    echo "FAIL $(basename "$f")"; echo "$out" | grep -v "PASS:" | sed 's/^/     /'; fail=1
  else
    echo "ok   $(basename "$f")  ($(echo "$out" | grep -c "PASS:") assertions)"
  fi
done

if [ "${SKIP_CONCURRENCY:-0}" != 1 ]; then
  echo "== concurrency"
  ( cd "$ROOT" && PF_DB="$DB" node "$HERE/concurrency.mjs" ) || fail=1
fi

if [ $fail -ne 0 ]; then echo "RESULT: FAILED"; exit 1; fi
echo "RESULT: ALL PASSED"
