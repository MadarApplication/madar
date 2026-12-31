#!/usr/bin/env bash
# Dumps the database of a running local Supabase, restores it into an empty database, and compares
# the two: rows in every table, privileges, row level security, policies, triggers and constraints.
# It proves that our schema and data survive a dump and restore. It does not prove that a hosted
# backup can be restored, and it does not cover the files in Storage.
#
# Usage: restore-rehearsal.sh <database container>
set -euo pipefail

container=$1
work=$(mktemp -d)
run() { docker exec -i -e PGPASSWORD=postgres "$container" "$@"; }
query() { run psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -h 127.0.0.1 -d "$1" -At; }

fingerprint() {
  query "$1" <<'SQL'
-- Both databases print names the same way.
set search_path = '';

select 'rows ' || n.nspname || '.' || c.relname || ' ' ||
       (xpath('/row/n/text()', query_to_xml(
          format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
 where n.nspname in ('app', 'auth', 'storage') and c.relkind in ('r', 'p')
 order by 1;

select 'table ' || n.nspname || '.' || c.relname || ' rls=' || c.relrowsecurity ||
       ' forced=' || c.relforcerowsecurity || ' acl=' || coalesce(
         (select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a), '-')
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
 where n.nspname in ('app', 'api') and c.relkind in ('r', 'p', 'v', 'S')
 order by 1;

select 'function ' || p.oid::regprocedure::text || ' definer=' || p.prosecdef || ' ' ||
       md5(p.prosrc) || ' acl=' || coalesce(
         (select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '-')
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('app', 'api')
 order by 1;

select 'policy ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || cmd || ' ' ||
       roles::text || ' ' || md5(coalesce(qual, '') || '|' || coalesce(with_check, ''))
  from pg_catalog.pg_policies where schemaname in ('app', 'storage') order by 1;

select 'trigger ' || t.tgrelid::regclass::text || ' ' || t.tgname || ' ' || t.tgenabled::text
  from pg_catalog.pg_trigger t
  join pg_catalog.pg_class c on c.oid = t.tgrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'app' and not t.tgisinternal
 order by 1;

select 'constraint ' || co.conrelid::regclass::text || ' ' || co.conname || ' ' || co.convalidated
  from pg_catalog.pg_constraint co join pg_catalog.pg_namespace n on n.oid = co.connamespace
 where n.nspname = 'app' and co.conrelid <> 0
 order by 1;
SQL
}

fingerprint postgres >"$work/before.txt"
# A rehearsal on an empty database would prove nothing.
if ! grep -qE '^rows app\.[a-z_]+ [1-9]' "$work/before.txt"; then
  echo 'The database holds no rows of ours: run this after the tests.' >&2
  exit 1
fi

run pg_dump -U supabase_admin -h 127.0.0.1 -Fc -d postgres -f /tmp/rehearsal.dump
run createdb -U supabase_admin -h 127.0.0.1 -T template0 restore_rehearsal
run pg_restore -U supabase_admin -h 127.0.0.1 -d restore_rehearsal --exit-on-error /tmp/rehearsal.dump
fingerprint restore_rehearsal >"$work/after.txt"

diff "$work/before.txt" "$work/after.txt"
for kind in rows table function policy trigger constraint; do
  echo "$kind: $(grep -c "^$kind " "$work/after.txt") lines identical"
done
