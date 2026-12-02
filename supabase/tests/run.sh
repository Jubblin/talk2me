#!/usr/bin/env bash
# Apply every migration to a fresh database on a plain Postgres, with a small
# stand-in for Supabase's auth and storage schemas, then run the SQL tests.
#
# Usage: supabase/tests/run.sh            (uses PG* env vars, e.g. PGHOST)
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${TEST_DB:-talk2me_test}
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -d postgres -c "drop database if exists $DB" -c "create database $DB"
"${PSQL[@]}" -d "$DB" -f tests/00_supabase_stub.sql
for f in migrations/*.sql; do
  echo "migrate: $f"
  "${PSQL[@]}" -d "$DB" -f "$f"
done
for f in tests/[1-9]*.sql; do
  echo "test: $f"
  "${PSQL[@]}" -d "$DB" -o /dev/null -f "$f"
done
