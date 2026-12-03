#!/usr/bin/env bash
# Edge function tests: deno unit tests + integration against a LOCAL Postgres (never a remote one).
#   1. unit tests (_shared, ai-insights, registry)   2. fresh db `pf_edge_it`: shim + migrations + seed
#   3. student-auth / student-api / student-booking served locally (real index.ts files), exercised with fetch.
# Env: DENO (path to deno), PGDIR/PGPORT/PGHOST as in supabase/tests/run.sh, EDGE_DB (default pf_edge_it).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FUNCS="$(dirname "$HERE")"
SUPA="$(dirname "$FUNCS")"
DENO="${DENO:-$(command -v deno || echo /tmp/claude-0/-home-user-peers/81a51452-f7fd-5128-88c1-fe3dff7211c0/scratchpad/denotool/node_modules/.bin/deno)}"
PGDIR="${PGDIR:-/var/tmp/pf-pg}"
export PGHOST="${PGHOST:-127.0.0.1}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}" PGCONNECT_TIMEOUT=5
DB="${EDGE_DB:-pf_edge_it}"
case "$PGHOST" in 127.0.0.1|localhost|::1) ;; *) echo "refusing non-local host: $PGHOST" >&2; exit 2 ;; esac

cd "$FUNCS"
echo "== deno check"
"$DENO" check student-auth/index.ts student-api/index.ts student-booking/index.ts instructor-auth/index.ts \
  instructor-api/index.ts ai-insights/index.ts super-admin/index.ts tests/integration.ts 2>&1 | grep -v "^.\[0m.\[32mCheck" || true
echo "== unit tests"
"$DENO" test -A --quiet _shared ai-insights tests/registry_test.ts tests/review_fixes_test.ts 2>&1 | grep -vE "punycode|post-test output|^$" | tail -15

PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
[ -n "$PGBIN" ] && export PATH="$PGBIN:$PATH"
as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
if ! pg_isready -q -h "$PGHOST" -p "$PGPORT"; then
  echo "== starting a local cluster in $PGDIR (port $PGPORT)"
  mkdir -p "$PGDIR"; [ "$(id -u)" = 0 ] && chown postgres "$PGDIR"
  [ -f "$PGDIR/data/PG_VERSION" ] || as_pg initdb -D "$PGDIR/data" -U postgres --auth=trust -E UTF8 >/dev/null
  as_pg pg_ctl -D "$PGDIR/data" -l "$PGDIR/server.log" -w \
    -o "-p $PGPORT -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off -c max_connections=200 -c wal_level=logical" start >/dev/null
fi

echo "== database $DB: shim + migrations + seed"
psql -X -q -v ON_ERROR_STOP=1 postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$SUPA/tests/shim.sql" >/dev/null
for f in "$SUPA"/migrations/*.sql; do
  PGOPTIONS="-c client_min_messages=warning" psql -X -q -v ON_ERROR_STOP=1 --single-transaction "$DB" -f "$f" >/dev/null
done
PGOPTIONS="-c client_min_messages=warning" psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$SUPA/tests/_lib.sql" >/dev/null
psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$HERE/seed.sql" >/dev/null
WORK="$(mktemp -d)"   # logs and the seed ids; small, left in place for inspection
SEED="$WORK/seed.json"
psql -X -At "$DB" -c "select j from public.it_seed" > "$SEED"

export SUPABASE_DB_URL="postgres://$PGUSER@$PGHOST:$PGPORT/$DB"
export PIN_PEPPER="test-pepper-0123456789-0123456789-abcdef"
export UNIV_ID_KEY="$(head -c 32 /dev/urandom | base64)" UNIV_ID_HMAC_KEY="$(head -c 32 /dev/urandom | base64)"
export AI_KEY_SECRET="$(head -c 32 /dev/urandom | base64)" VAULT_KEY="$(head -c 32 /dev/urandom | base64)"
export ALLOWED_ORIGINS="https://app.example.test" SITE_URL="https://app.example.test"

PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT
serve() {  # name port
  DENO_SERVE_ADDRESS="tcp:127.0.0.1:$2" "$DENO" run -A --quiet "$FUNCS/$1/index.ts" >"$WORK/$1.log" 2>&1 &
  PIDS+=($!)
}
P=${EDGE_PORT_BASE:-18700}
serve student-auth $P; serve student-api $((P+1)); serve student-booking $((P+2))
for i in $(seq 1 60); do
  ok=1; for k in 0 1 2; do curl -s -o /dev/null "http://127.0.0.1:$((P+k))/" || ok=0; done
  [ $ok = 1 ] && break; sleep 0.5
done

echo "== integration"
EDGE_SEED="$SEED" EDGE_AUTH="http://127.0.0.1:$P" EDGE_API="http://127.0.0.1:$((P+1))" EDGE_BOOKING="http://127.0.0.1:$((P+2))" \
  "$DENO" run -A --quiet "$HERE/integration.ts"
echo "== server logs: $WORK"
