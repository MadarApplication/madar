import { DOCUMENT_KINDS, DOCUMENT_MAX_BYTES, DOCUMENT_TYPES } from '@madar/contracts';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Caller, TestDatabase } from './harness';

interface Result {
  ok: boolean;
  code?: string;
  id?: string;
  state?: string;
  [key: string]: unknown;
}
const PROPERTY = '00000000-0000-4000-8000-00000000000a';
const SHA = 'a'.repeat(64);
const SERVER: Caller = { role: 'service_role' };

let db: TestDatabase;
let sales: Caller;
beforeAll(async () => {
  db = await TestDatabase.create();
  const sub = await db.staff('+201000000101', 'sales');
  sales = as(sub);
  await db.property(sub, { id: PROPERTY });
});
beforeEach(() => gate(null));

const as = (sub: string, aal: 'aal1' | 'aal2' = 'aal2'): Caller => ({
  role: 'authenticated',
  sub,
  aal,
});
/** This file is about files. The real rules of a property are in properties.test.ts. */
const gate = (answer: string | null) =>
  db.admin(
    `create or replace function app.document_gate(
       p_property uuid, p_deal uuid, p_lead uuid, p_kind text, p_write boolean)
     returns text language sql stable set search_path = '' as $$ select ${answer === null ? 'null' : `'${answer}'`}::text $$`,
  );
async function call(caller: Caller, fn: string, ...args: unknown[]): Promise<Result> {
  const list = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await db.as<{ r: Result }>(caller, `select api.${fn}(${list}) as r`, args))[0]!.r;
}
const begin = (caller = sales, record: unknown = PROPERTY, replaces: string | null = null) =>
  call(caller, 'begin_document_upload', 'property', record, 'ownership', replaces);
const register = (id: string, sha = SHA, type = 'application/pdf') =>
  call(SERVER, 'register_document', id, type, 1000, sha);
const scan = (id: string, verdict: string, sha = SHA) =>
  call(
    SERVER,
    'record_document_scan',
    ...[id, sha, verdict, verdict === 'clean' ? null : 'DEMO-Finding', 'DEMO 1', '2026-12-29'],
  );
async function upload(replaces: string | null = null) {
  const { id } = await begin(sales, PROPERTY, replaces);
  expect((await register(id!)).ok).toBe(true);
  return id!;
}
const audit = (id: string) =>
  db.admin<{ action: string; result: string; code: string | null }>(
    `select action, result, detail ->> 'code' as code from app.audit_log where record_id = $1 order by id`,
    [id],
  );

describe('limits (D-28)', () => {
  it('are the same in the contract, the tables and both buckets', async () => {
    const buckets = await db.admin(`select * from storage.buckets order by id`);
    expect(buckets).toHaveLength(2);
    for (const bucket of buckets) {
      expect(bucket).toMatchObject({
        public: false,
        file_size_limit: DOCUMENT_MAX_BYTES,
        allowed_mime_types: Object.keys(DOCUMENT_TYPES),
      });
    }
    const id = (await begin()).id!;
    for (const type of Object.keys(DOCUMENT_TYPES)) {
      const { id: next } = await begin();
      const r = await call(SERVER, 'register_document', next, type, DOCUMENT_MAX_BYTES, SHA);
      expect(r.ok).toBe(true);
    }
    for (const [type, size] of [
      ['application/msword', 10],
      ['application/pdf', DOCUMENT_MAX_BYTES + 1],
      ['application/pdf', 0],
    ])
      await expect(call(SERVER, 'register_document', id, type, size, SHA)).rejects.toThrow(/check/);
    for (const kind of DOCUMENT_KINDS) {
      const r = await call(sales, 'begin_document_upload', 'deal', PROPERTY, kind);
      const type = kind === 'photo' ? 'image/jpeg' : 'application/pdf';
      expect((await register(r.id!, SHA, type)).ok).toBe(true);
    }
  });
});

describe('who may use documents', () => {
  it('finds nothing without a property, and no deal before module 3.2', async () => {
    const id = await upload();
    const fresh = await TestDatabase.create();
    const [row] = await fresh.admin(
      `select app.document_gate($1, null, null, 'ownership', false) as property,
              app.document_gate(null, $1, null, 'contract', false) as deal`,
      [PROPERTY],
    );
    expect(row).toEqual({ property: 'NOT_FOUND', deal: 'NOT_FOUND' });
    await gate('NOT_FOUND');
    for (const role of ['executive', 'sales_manager', 'system_reviewer', 'finance']) {
      const person = as(await db.staff(`+2010000002${role.length}`, role));
      expect((await begin(person)).code).toBe('NOT_FOUND');
      expect((await call(person, 'get_document', id)).code).toBe('NOT_FOUND');
      expect((await call(person, 'open_document', id)).code).toBe('NOT_FOUND');
    }
  });

  it('needs a staff member with the second factor, even when the record is open to all', async () => {
    const id = await upload();
    await scan(id, 'clean');
    const [customer] = await db.admin<{ sub: string }>(
      `with c as (insert into app.contacts (phone_e164) values ('+201000000301') returning id)
       insert into app.accounts (contact_id, kind, auth_user_id) select id, 'external', gen_random_uuid()
       from c returning auth_user_id as sub`,
    );
    const halfway = await db.staff('+201000000302', 'executive');
    for (const caller of [as(customer!.sub), as(halfway, 'aal1')]) {
      expect((await begin(caller)).code).toBe('FORBIDDEN');
      expect((await call(caller, 'get_document', id)).code).toBe('FORBIDDEN');
      expect((await call(caller, 'open_document', id)).code).toBe('FORBIDDEN');
    }
    for (const fn of ['get_document', 'open_document'])
      await expect(call({ role: 'anon' }, fn, id)).rejects.toThrow(/permission denied/);
  });

  it('T-04: lets nobody but the server say what a file is or that it is clean', async () => {
    const { id } = await begin();
    await expect(
      call(sales, 'register_document', id, 'application/pdf', 1000, SHA),
    ).rejects.toThrow(/permission denied/);
    await expect(
      call(sales, 'record_document_scan', id, SHA, 'clean', null, 'x', '2026-12-29'),
    ).rejects.toThrow(/permission denied/);
    for (const table of ['documents', 'document_uploads', 'document_scans'])
      await expect(db.as(sales, `select * from app.${table}`)).rejects.toThrow(/permission denied/);
  });

  it('records who was refused and on what', async () => {
    await gate('FORBIDDEN');
    const record = crypto.randomUUID();
    expect((await begin(sales, record)).code).toBe('FORBIDDEN');
    expect(await audit(record)).toEqual([
      { action: 'document.upload', result: 'refused', code: 'FORBIDDEN' },
    ]);
  });
});

describe('from upload to opening (BR-67)', () => {
  it('opens only after a clean scan, and records every opening', async () => {
    const id = await upload();
    expect(await call(sales, 'get_document', id)).toMatchObject({
      state: 'scanning',
      sha256: SHA,
      uploadedBy: 'DEMO Staff',
      refNo: expect.stringMatching(/^DOC-\d{4}-\d{6}$/) as string,
    });
    expect((await call(sales, 'open_document', id)).code).toBe('DOCUMENT_NOT_READY');
    expect((await scan(id, 'clean')).state).toBe('available');
    expect((await call(sales, 'open_document', id)).ok).toBe(true);
    expect((await call(sales, 'open_document', id)).ok).toBe(true);
    expect((await audit(id)).map((a) => `${a.action} ${a.code ?? a.result}`)).toEqual([
      'document.upload ok',
      'document.open DOCUMENT_NOT_READY',
      'document.scan ok',
      'document.open ok',
      'document.open ok',
    ]);
  });

  it.each(['infected', 'locked'])('keeps a file closed for good when it is %s', async (verdict) => {
    const id = await upload();
    await scan(id, 'clean');
    expect((await scan(id, verdict)).state).toBe(verdict);
    expect((await scan(id, 'clean')).state).toBe(verdict);
    expect((await call(sales, 'open_document', id)).code).toBe('DOCUMENT_BLOCKED');
  });

  it('refuses a verdict about other bytes than the registered ones', async () => {
    const id = await upload();
    expect((await scan(id, 'clean', 'b'.repeat(64))).code).toBe('DOCUMENT_CHANGED');
    expect((await call(sales, 'get_document', id)).state).toBe('scanning');
    expect((await audit(id)).at(-1)).toMatchObject({ action: 'document.scan', result: 'refused' });
  });

  it('can be repeated after a crash without doing anything twice', async () => {
    const id = await upload();
    expect((await register(id)).ok).toBe(true);
    expect((await register(id, 'b'.repeat(64))).ok).toBe(false);
    await scan(id, 'clean');
    await scan(id, 'clean');
    expect((await audit(id)).filter((a) => a.result === 'ok')).toHaveLength(2);
    expect(
      await db.admin(`select 1 from app.document_scans where document_id = $1`, [id]),
    ).toHaveLength(1);
  });
});

describe('AT-38: documents never change (BR-38)', () => {
  it('cannot be edited or deleted, even by the table owner', async () => {
    await scan(await upload(), 'clean');
    for (const [table, column] of [
      ['documents', 'sha256'],
      ['document_scans', 'engine'],
    ])
      for (const sql of [
        `delete from app.${table}`,
        `update app.${table} set ${column} = ${column}`,
        `truncate app.${table} cascade`,
      ])
        await expect(db.admin(sql)).rejects.toThrow(/insert-only/);
  });

  it('are corrected by a new version of the same paper, in one line', async () => {
    const first = await upload();
    // Two people correct the same document at the same time. The later one is told.
    const [a, b] = [await begin(sales, PROPERTY, first), await begin(sales, PROPERTY, first)];
    expect((await register(a.id!)).ok).toBe(true);
    expect((await register(b.id!)).code).toBe('STALE_VERSION');
    expect(await call(sales, 'get_document', first)).toMatchObject({ replacedById: a.id });
    expect(await call(sales, 'get_document', a.id)).toMatchObject({ replacesId: first });

    expect((await begin(sales, PROPERTY, first)).code).toBe('STALE_VERSION');
    expect((await begin(sales, crypto.randomUUID(), a.id)).code).toBe('STALE_VERSION');
    const other = await call(sales, 'begin_document_upload', 'property', PROPERTY, 'licence', a.id);
    expect(other.code).toBe('STALE_VERSION');
  });
});
