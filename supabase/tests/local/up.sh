#!/bin/bash
# Local stand-in for the Supabase project: Postgres, PostgREST and a fake login.
# Runs in the foreground; Ctrl-C stops and deletes everything.
#   POSTGREST=/path/to/postgrest supabase/tests/local/up.sh
# Then run the app with:
#   NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local
# Login: test@reset.invalid / test-password-123
# SQL:   psql -h 127.0.0.1 -p 54332 -U postgres
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
SUPA="$(cd "$DIR/../.." && pwd)"
BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
POSTGREST="${POSTGREST:-postgrest}"
export JWT_SECRET="local-testing-secret-at-least-32-characters"
WORK="$(mktemp -d)"
[ "$(id -u)" = "0" ] && chown postgres "$WORK"
run() { if [ "$(id -u)" = "0" ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
cleanup() { kill $(jobs -p) 2>/dev/null || true; run "$BIN/pg_ctl -D $WORK/data -m immediate stop >/dev/null" || true; rm -rf "$WORK"; }
trap cleanup EXIT
run "$BIN/initdb -D $WORK/data -U postgres -A trust >/dev/null"
run "$BIN/pg_ctl -D $WORK/data -o '-p 54332 -k $WORK' -l $WORK/log -w start >/dev/null"
P="psql -h 127.0.0.1 -p 54332 -U postgres -v ON_ERROR_STOP=1 -q -o /dev/null"
$P -f "$SUPA/tests/stub.sql"
for f in "$SUPA"/migrations/*.sql; do $P -f "$f"; done
$P -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'test@reset.invalid')"
PGRST_DB_URI="postgres://postgres@127.0.0.1:54332/postgres" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon \
  PGRST_JWT_SECRET="$JWT_SECRET" PGRST_SERVER_PORT=54331 PGRST_LOG_LEVEL=error "$POSTGREST" &
node "$DIR/gateway.mjs" &
wait
