#!/bin/bash
# Runs the SQL tests against a throwaway local Postgres 16 with a stub of the
# Supabase auth schema. Usage: supabase/tests/run.sh
# Needs: Postgres 16 binaries (initdb, pg_ctl, psql). Does not touch Supabase.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$DIR")"
BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
WORK="$(mktemp -d)"
RUN_AS=""
if [ "$(id -u)" = "0" ]; then chown postgres "$WORK"; RUN_AS="su postgres -c"; fi
run() { if [ -n "$RUN_AS" ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $WORK/data -U postgres -A trust >/dev/null"
run "$BIN/pg_ctl -D $WORK/data -o '-p 54330 -k $WORK' -l $WORK/log -w start >/dev/null"
trap 'run "$BIN/pg_ctl -D $WORK/data -m immediate stop >/dev/null"; rm -rf "$WORK"' EXIT
P="psql -h $WORK -p 54330 -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
T="$P -o /dev/null"
$P -f "$DIR/stub.sql"
for f in "$ROOT"/migrations/*.sql; do $P -f "$f"; done
for t in "$DIR"/*.test.sql; do
  echo "--- $(basename "$t")"
  $T -f "$t"
done
echo "SQL tests passed."
