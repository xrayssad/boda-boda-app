#!/usr/bin/env bash
# Copies the whole TwendeGo database to another, empty PostgreSQL (Neon or Supabase, for example).
# The old database is only read. Needs Docker, for PostgreSQL tools new enough for any server.
#   ./move_database.sh            copy old to new, then compare
#   ./move_database.sh --backup   only save a dump of one database
# It asks for the addresses without showing them; OLD_URL and NEW_URL in the environment also work.
set -euo pipefail
umask 077  # the dump holds phone numbers and login tokens: readable by you only
IMAGE=postgres:18-alpine
DIR="${BACKUP_DIR:-$HOME/twendego-backups}"
MODE="${1:-}"

die() { echo "STOPPED: $*" >&2; exit 1; }
[ -z "$MODE" ] || [ "$MODE" = --backup ] || die "Unknown option $MODE"

ask() {  # ask NAME "question"
  if [ -z "${!1:-}" ]; then read -rsp "$2: " "${1?}"; echo; fi
  case "${!1}" in
    postgres://*|postgresql://*) ;;
    *) die "That address does not start with postgresql://" ;;
  esac
  case "${!1}" in
    *@db.*.supabase.co*) die "That is Supabase's direct address, which Render cannot reach. Copy the Session pooler one." ;;
    *-pooler.*.neon.tech*) die "That is Neon's pooled address. Turn off 'Connection pooling' and copy it again." ;;
    *pooler.supabase.com:6543*) die "That is the Transaction pooler. Copy the Session pooler one (port 5432)." ;;
  esac
  export "${1?}"
}

pg() {  # run a command line with the PostgreSQL tools; it sees OLD_URL and NEW_URL
  docker run --rm -i --network host -e OLD_URL -e NEW_URL -e PGCONNECT_TIMEOUT=15 \
    "$IMAGE" sh -euc "$1"
}

counts() {  # counts OLD_URL: "table rows" for every table
  pg "psql \"\$$1\" -XqAt -F ' ' -v ON_ERROR_STOP=1" <<'SQL'
SELECT format('SELECT %L, count(*) FROM public.%I;', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C"
\gexec
SQL
}

ask OLD_URL "Address of the database to copy (on Render: External Database URL)"
export NEW_URL="${NEW_URL:-}"
if [ -z "$MODE" ]; then
  ask NEW_URL "Address of the new database (Neon: with Connection pooling off. Supabase: Session pooler)"
  [ "$OLD_URL" != "$NEW_URL" ] || die "Both addresses are the same."
  echo "Checking the new database..."
  found="$(pg "psql \"\$NEW_URL\" -XqAt -c \"SELECT count(*) FROM pg_tables WHERE schemaname = 'public'\"")" \
    || die "Cannot open the new database."
  [ "$found" = 0 ] || die "The new database already has $found tables. Nothing was changed."
fi

mkdir -p "$DIR"
DUMP="$DIR/twendego-$(date +%Y%m%d-%H%M%S).sql"
echo "Reading the old database..."
before="$(counts OLD_URL)" || die "Cannot read the old database. Is your IP address allowed there?"
[ -n "$before" ] || die "The old database has no tables."
pg 'pg_dump "$OLD_URL" --no-owner --no-privileges --no-comments' > "$DUMP" || { rm -f "$DUMP"; die "The dump failed."; }
echo "Saved $DUMP"
[ -z "$MODE" ] || exit 0

echo "Writing the new database..."
# One transaction: it arrives whole or not at all.
pg 'psql "$NEW_URL" -Xq -v ON_ERROR_STOP=1 --single-transaction' < "$DUMP" > /dev/null \
  || die "The copy failed and was undone. The old database is untouched."

# Supabase offers every table in "public" on the web through these roles. Django does not use them.
pg 'psql "$NEW_URL" -Xq -v ON_ERROR_STOP=1 --single-transaction' <<'SQL' || die "The data is copied, but closing Supabase's Data API failed. Turn it off in the dashboard before using this database."
SELECT format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %1$I;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %1$I;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %1$I;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %1$I;', rolname)
FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
\gexec
SQL

echo "Comparing..."
copied="$(counts NEW_URL)"
now="$(counts OLD_URL)"
if [ "$copied" != "$now" ]; then
  diff <(echo "$now") <(echo "$copied") || true
  die "The row counts differ (< old, > new). Was the API still running? Do not switch yet."
fi
echo "$copied" | column -t
echo "DONE: all $(echo "$copied" | wc -l) tables match. Now set DATABASE_URL to the new address."
