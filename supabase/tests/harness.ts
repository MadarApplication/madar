import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const migrations = fileURLToPath(new URL('../migrations/', import.meta.url));

/**
 * What Supabase provides before our migrations run. `auth.uid()` and `auth.jwt()` read the same
 * request setting that PostgREST fills in, so the policies under test are the real ones.
 */
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select (auth.jwt() ->> 'sub')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
`;

export type Caller =
  | { role: 'anon' }
  | { role: 'service_role' }
  | { role: 'authenticated'; sub: string; aal: 'aal1' | 'aal2' };

export interface Row {
  [column: string]: unknown;
}

export class TestDatabase {
  readonly pg: PGlite;
  private constructor(pg: PGlite) {
    this.pg = pg;
  }

  private static migrated: Promise<PGlite> | undefined;

  /** Migrates once per test file and then copies the result, which takes a fraction of the time. */
  static async create(): Promise<TestDatabase> {
    this.migrated ??= this.migrate();
    const source = await this.migrated;
    return new TestDatabase((await source.clone()) as PGlite);
  }

  private static async migrate(): Promise<PGlite> {
    const pg = new PGlite();
    await pg.exec(SUPABASE_STUB);
    for (const file of readdirSync(migrations).sort()) {
      if (!file.endsWith('.sql')) continue;
      try {
        await pg.exec(readFileSync(migrations + file, 'utf8'));
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${String(error)}`, { cause: error });
      }
    }
    return pg;
  }

  /** Runs as the database owner. Only for arranging data and inspecting results. */
  async admin<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pg.query<T>(sql, params)).rows;
  }

  /** Runs one statement exactly as the Data API would for this caller. */
  async as<T = Row>(caller: Caller, sql: string, params: unknown[] = []): Promise<T[]> {
    return this.pg.transaction(async (tx) => {
      const claims =
        caller.role === 'authenticated' ? { sub: caller.sub, aal: caller.aal } : undefined;
      await tx.query(
        `select set_config('request.jwt.claims', $1, true),
                set_config('request.headers', '{"x-request-id":"test-request"}', true)`,
        [claims ? JSON.stringify(claims) : ''],
      );
      await tx.exec(`set local role ${caller.role}`);
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  /** Creates a staff member with a linked login. Returns the auth user id. */
  async staff(phone: string, ...roles: string[]): Promise<string> {
    const [row] = await this.admin<{ sub: string }>(
      `with c as (insert into app.contacts (phone_e164, name) values ($1, 'DEMO Staff') returning id),
            a as (insert into app.accounts (contact_id, kind, auth_user_id)
                  select id, 'staff', gen_random_uuid() from c returning id, auth_user_id),
            s as (insert into app.staff (account_id) select id from a returning id),
            r as (insert into app.staff_roles (staff_id, role) select s.id, unnest($2::text[]) from s)
       select auth_user_id as sub from a`,
      [phone, roles],
    );
    return row!.sub;
  }

  /** Adds a draft with its default component, as `api.create_property` leaves it. Returns its id. */
  async property(
    addedBy: string,
    { id = crypto.randomUUID(), area = '10th-of-ramadan', state = 'draft' } = {},
  ): Promise<string> {
    await this.admin(
      `with p as (
         insert into app.properties (id, type_id, area_id, name, source, added_by, state)
         select $1, t.id, a.id, 'DEMO Property', 'owner', s.id, $4
         from app.property_types t, app.areas a, app.staff s join app.accounts x on x.id = s.account_id
         where t.code = 'warehouse' and a.code = $2 and x.auth_user_id = $3 returning id),
       c as (insert into app.components (property_id, position, name, kind, area_m2)
         select id, 1, 'DEMO', 'whole', 100 from p)
       insert into app.property_private (property_id) select id from p`,
      [id, area, addedBy, state],
    );
    return id;
  }

  /** Gives a person their areas, by the codes of the areas. */
  async areas(sub: string, ...codes: string[]) {
    await this.admin(
      `insert into app.staff_areas (staff_id, area_id)
       select s.id, a.id from app.staff s join app.accounts x on x.id = s.account_id, app.areas a
       where x.auth_user_id = $1 and a.code = any ($2::text[])`,
      [sub, codes],
    );
  }

  async privacyText(): Promise<string> {
    const [row] = await this.admin<{ id: string }>(
      `insert into app.content_versions (kind, version_no, body_ar) values ('privacy', 1, 'DEMO') returning id`,
    );
    return row!.id;
  }
}

/** The six digits an authenticator app would show for this secret. */
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function totp(secret: string, at = Date.now()): string {
  let bits = '';
  for (const char of secret) bits += BASE32.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const value = mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}
