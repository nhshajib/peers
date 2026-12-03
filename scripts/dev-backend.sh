#!/usr/bin/env bash
# Local backend for frontend work: Postgres (migrations + dev seed), the three student
# edge functions, and a gateway on :54321 that the app reaches via `npm run dev:local`.
# Dev only; never touches the Supabase project. Ctrl+C stops everything.
#
#   bash scripts/dev-backend.sh            # start (rebuilds the pf_dev database)
#   PF_DEV_KEEP=1 bash scripts/dev-backend.sh   # start without rebuilding the database
# Second instance (own db and ports):
#   PF_DEV_DB=pf_dev_b EDGE_PORT_BASE=18900 PF_GATEWAY_PORT=54331 PF_DEV_LOGS=/tmp/pf-dev-b \
#   PF_ALLOWED_ORIGINS=http://localhost:5183,http://127.0.0.1:5183 bash scripts/dev-backend.sh
#   VITE_SUPABASE_URL=http://127.0.0.1:54331 npx vite --mode localdev --port 5183
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SUPA="$ROOT/supabase"; FUNCS="$SUPA/functions"
DENO="${DENO:-$(command -v deno || echo /tmp/claude-0/-home-user-peers/81a51452-f7fd-5128-88c1-fe3dff7211c0/scratchpad/denotool/node_modules/.bin/deno)}"
PGDIR="${PGDIR:-/var/tmp/pf-pg}"
export PGHOST=127.0.0.1 PGPORT="${PGPORT:-54329}" PGUSER=postgres PGCONNECT_TIMEOUT=5
DB="${PF_DEV_DB:-pf_dev}"
BASE="${EDGE_PORT_BASE:-18800}"
GATEWAY="${PF_GATEWAY_PORT:-54321}"
PEPPER="dev-pepper-not-secret-0123456789abcdef"

PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
[ -n "$PGBIN" ] && export PATH="$PGBIN:$PATH"
as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
if ! pg_isready -q -h "$PGHOST" -p "$PGPORT"; then
  mkdir -p "$PGDIR"; [ "$(id -u)" = 0 ] && chown postgres "$PGDIR"
  [ -f "$PGDIR/data/PG_VERSION" ] || as_pg initdb -D "$PGDIR/data" -U postgres --auth=trust -E UTF8 >/dev/null
  as_pg pg_ctl -D "$PGDIR/data" -l "$PGDIR/server.log" -w \
    -o "-p $PGPORT -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off -c max_connections=200 -c wal_level=logical" start >/dev/null
fi

if [ -z "${PF_DEV_KEEP:-}" ]; then
  echo "== building $DB"
  psql -X -q -v ON_ERROR_STOP=1 postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
  psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$SUPA/tests/shim.sql" >/dev/null
  for f in "$SUPA"/migrations/*.sql; do
    PGOPTIONS="-c client_min_messages=warning" psql -X -q -v ON_ERROR_STOP=1 --single-transaction "$DB" -f "$f" >/dev/null
  done
  PGOPTIONS="-c client_min_messages=warning" psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$SUPA/tests/_lib.sql" >/dev/null
  PGOPTIONS="-c client_min_messages=warning -c pf.pepper=$PEPPER" psql -X -q -v ON_ERROR_STOP=1 "$DB" -f "$SUPA/dev/seed.sql" >/dev/null
fi
echo "== seed: $(psql -X -At "$DB" -c 'select j from public.dev_seed')"

export SUPABASE_DB_URL="postgres://$PGUSER@$PGHOST:$PGPORT/$DB"
export PIN_PEPPER="$PEPPER"
export UNIV_ID_KEY="ZGV2LWtleS1ub3Qtc2VjcmV0LTAxMjM0NTY3ODlhYmM=" UNIV_ID_HMAC_KEY="ZGV2LWhtYWMtbm90LXNlY3JldC0wMTIzNDU2Nzg5YWI="
export AI_KEY_SECRET="ZGV2LWFpLW5vdC1zZWNyZXQtMDEyMzQ1Njc4OWFiY2Q=" VAULT_KEY="ZGV2LXZhdWx0LW5vdC1zZWNyZXQtMDEyMzQ1Njc4OWE="
export ALLOWED_ORIGINS="${PF_ALLOWED_ORIGINS:-http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173,http://localhost:5179,http://127.0.0.1:5179}"
export SITE_URL="http://localhost:5173"

LOGS="${PF_DEV_LOGS:-/tmp/pf-dev-logs}"; mkdir -p "$LOGS"
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT INT TERM
serve() { DENO_SERVE_ADDRESS="tcp:127.0.0.1:$2" "$DENO" run -A --quiet "$FUNCS/$1/index.ts" >"$LOGS/$1.log" 2>&1 & PIDS+=($!); }
serve student-auth "$BASE"; serve student-api $((BASE + 1)); serve student-booking $((BASE + 2))
node "$ROOT/scripts/dev-proxy.mjs" "$GATEWAY" "$BASE" >"$LOGS/gateway.log" 2>&1 & PIDS+=($!)

for i in $(seq 1 80); do
  ok=1; for k in 0 1 2; do curl -s -o /dev/null "http://127.0.0.1:$((BASE + k))/" || ok=0; done
  [ $ok = 1 ] && break; sleep 0.5
done
echo "== ready: gateway http://127.0.0.1:$GATEWAY  (logs in $LOGS)"
echo "   run the app with: npm run dev:local"
wait
