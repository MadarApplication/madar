import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ANON_FUNCTIONS, AUTHENTICATED_FUNCTIONS } from '../../../supabase/tests/exposed';

/**
 * Supabase grants things by default that the embedded database of the other tests does not, so what
 * a browser key can reach is read from the real one (14-testing-strategy.md).
 */
const rows = (query: string) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_madar', 'psql', '-qtAU', 'postgres'], {
    input: `\\set ON_ERROR_STOP on\n${query}`,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const functions = (role: string) =>
  rows(`select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('app', 'api', 'authz') and has_function_privilege('${role}', p.oid, 'execute')
      and has_schema_privilege('${role}', n.oid, 'usage');`).sort();

describe('what a browser key reaches on a real Supabase', () => {
  it('runs only the listed functions', () => {
    expect(functions('anon')).toEqual([...ANON_FUNCTIONS].sort());
    expect(functions('authenticated')).toEqual([...AUTHENTICATED_FUNCTIONS].sort());
  });

  it('writes no table, reads only the three meant to be read, and every row is guarded', () => {
    const held = (privileges: string) =>
      rows(`select r.role || ' ' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        cross join unnest(array['anon', 'authenticated']) r(role)
        where n.nspname = 'app' and c.relkind in ('r', 'v')
          and has_schema_privilege(r.role, n.oid, 'usage')
          and has_table_privilege(r.role, c.oid, '${privileges}');`).sort();
    expect(held('insert, update, delete, truncate')).toEqual([]);
    // Which rows of these a person sees is decided by a policy on each: the audit log needs
    // \`audit.read\`. The schema is not served by the Data API at all.
    expect(held('select')).toEqual([
      'anon areas',
      'anon property_types',
      'authenticated areas',
      'authenticated audit_log',
      'authenticated property_types',
    ]);
    expect(
      rows(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'app' and c.relkind = 'r'
          and not (c.relrowsecurity and c.relforcerowsecurity);`),
    ).toEqual([]);
  });
});
