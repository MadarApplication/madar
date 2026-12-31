import { beforeAll, describe, expect, it } from 'vitest';
import { type Caller, TestDatabase } from './harness';

interface Result {
  ok: boolean;
  code?: string;
  id: string;
  [key: string]: unknown;
}
interface Account extends Result {
  roles: { role: string; state: string; reason: string | null }[];
  companies: { name: string; registerNo: string; state: string }[];
}
interface Seen extends Result {
  documents: { kind: string; state: string }[];
  company: { recordName: string; otherPeople: number } | null;
}

const SERVER: Caller = { role: 'service_role' };
const SHA = 'b'.repeat(64);
const as = (sub: string, aal: 'aal1' | 'aal2' = 'aal2'): Caller => ({
  role: 'authenticated',
  sub,
  aal,
});

let db: TestDatabase;
/** Dina reviews systems and verifies roles. Amr collects, and verifies nothing. */
let dina: Caller, amr: Caller, boss: Caller;
let phones = 400;

beforeAll(async () => {
  db = await TestDatabase.create();
  dina = as(await db.staff('+201000000101', 'system_reviewer'));
  amr = as(await db.staff('+201000000102', 'data_collector'));
  boss = as(await db.staff('+201000000103', 'executive'));
});

async function call<T = Result>(caller: Caller, fn: string, ...args: unknown[]): Promise<T> {
  const list = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await db.as<{ r: T }>(caller, `select api.${fn}(${list}) as r`, args))[0]!.r;
}

async function customer(): Promise<Caller> {
  const [row] = await db.admin<{ sub: string }>(
    `with c as (insert into app.contacts (phone_e164) values ($1) returning id)
     insert into app.accounts (contact_id, kind, auth_user_id)
     select id, 'external', gen_random_uuid() from c returning auth_user_id as sub`,
    [`+2010000${++phones}00`],
  );
  return as(row!.sub, 'aal1');
}

const account = (who: Caller) => call<Account>(who, 'my_account');
const roles = async (who: Caller) => (await call<{ roles: string[] } & Result>(who, 'me')).roles;
/** The newest request, as a reviewer finds it in the list. */
async function newest(): Promise<string> {
  const [row] = await db.admin<{ id: string }>(
    `select id from app.verification_requests order by ref_no desc limit 1`,
  );
  return row!.id;
}
async function attach(request: string, kind: string, verdict: 'clean' | 'infected' = 'clean') {
  const upload = await call(dina, 'begin_document_upload', 'verification', request, kind);
  expect(upload).toMatchObject({ ok: true });
  await call(SERVER, 'register_document', upload.id, 'application/pdf', 1000, SHA);
  const finding = verdict === 'clean' ? null : 'DEMO-Finding';
  await call(
    SERVER,
    'record_document_scan',
    ...[upload.id, SHA, verdict, finding, 'DEMO 1', '2026-12-29'],
  );
  return upload.id;
}
async function papersOf(request: string) {
  const rows = await db.admin<{ id: string }>(
    `select id from app.documents d where d.verification_id = $1
     and not exists (select 1 from app.documents n where n.replaces_id = d.id)`,
    [request],
  );
  return JSON.stringify(rows.map((r) => r.id));
}
const decide = async (
  who: Caller,
  request: string,
  verdict: string,
  reason?: string,
  until?: string,
  seen?: string,
) =>
  call(
    who,
    'decide_verification',
    ...[request, verdict, reason ?? null, until ?? null, seen ?? (await papersOf(request))],
  );

describe('AT-04: verification per role (BR-04)', () => {
  it('gives a broker role nothing until the register paper is approved, and ends it on expiry', async () => {
    const person = await customer();
    expect(await call(person, 'request_role', 'broker', 'DEMO Broker', 'REG-1')).toMatchObject({
      ok: true,
    });
    const request = await newest();
    expect((await account(person)).roles).toEqual([
      { role: 'broker', state: 'pending', reason: null },
    ]);
    expect(await roles(person)).toEqual([]);
    expect((await call(person, 'request_role', 'broker', 'DEMO Broker', 'REG-1')).code).toBe(
      'ALREADY_REQUESTED',
    );

    expect((await decide(dina, request, 'approved', undefined, '2030-01-01')).code).toBe(
      'PAPERS_MISSING',
    );
    await attach(request, 'broker_registration', 'infected');
    expect((await decide(dina, request, 'approved', undefined, '2030-01-01')).code).toBe(
      'PAPERS_MISSING',
    );
    const second = await customer();
    await call(second, 'request_role', 'broker', 'DEMO Other', 'REG-2');
    const other = await newest();
    await attach(other, 'broker_registration');
    for (const until of [undefined, '2020-01-01'])
      expect((await decide(dina, other, 'approved', undefined, until)).code).toBe(
        'VALIDATION_FAILED',
      );
    expect(await decide(dina, other, 'approved', undefined, '2030-01-01')).toMatchObject({
      ok: true,
    });
    expect(await roles(second)).toEqual(['broker']);
    expect((await decide(boss, other, 'rejected', 'DEMO reason')).code).toBe('REQUEST_DECIDED');
    expect(
      (await call(dina, 'begin_document_upload', 'verification', other, 'broker_registration'))
        .code,
    ).toBe('REQUEST_DECIDED');

    // The registration runs out: nothing is rewritten, and the role stops counting.
    await db.admin(`alter table app.verification_decisions disable trigger forbid_row_change`);
    await db.admin(
      `update app.verification_decisions set expires_on = '2020-01-01' where request_id = $1`,
      [other],
    );
    await db.admin(`alter table app.verification_decisions enable trigger forbid_row_change`);
    expect((await account(second)).roles[0]!.state).toBe('expired');
    expect(await roles(second)).toEqual([]);
  });

  it('asks a referrer for the national ID, and lets a rejected person ask again', async () => {
    const person = await customer();
    await call(person, 'request_role', 'referrer', 'DEMO Referrer', null);
    const request = await newest();
    expect(
      (await call(dina, 'begin_document_upload', 'verification', request, 'tax_card')).code,
    ).toBe('FORBIDDEN');
    expect((await decide(dina, request, 'rejected')).code).toBe('VALIDATION_FAILED');
    await decide(dina, request, 'rejected', 'DEMO: the card cannot be read');
    expect((await account(person)).roles).toEqual([
      { role: 'referrer', state: 'rejected', reason: 'DEMO: the card cannot be read' },
    ]);
    expect(await roles(person)).toEqual([]);
    expect(await call(person, 'request_role', 'referrer', 'DEMO Referrer', null)).toMatchObject({
      ok: true,
    });
    await attach(await newest(), 'national_id');
    await decide(dina, await newest(), 'approved');
    expect(await roles(person)).toEqual(['referrer']);
  });

  it('offers no other role, and no more than five requests in a day', async () => {
    const person = await customer();
    for (const role of ['owner', 'seeker', 'executive'])
      expect((await call(person, 'request_role', role, 'DEMO Name', null)).code).toBe(
        'VALIDATION_FAILED',
      );
    for (let n = 1; n <= 5; n++)
      await call(person, 'request_company', 'DEMO Co', `90${n}`, '123456789', 'employee');
    expect((await call(person, 'request_role', 'referrer', 'DEMO Name', null)).code).toBe(
      'RATE_LIMITED',
    );
  });
});

describe('AT-01: a company is its own record (BR-01)', () => {
  it('links two people in two capacities, and verifying one claim says nothing of the other', async () => {
    const first = await customer();
    const second = await customer();
    await call(first, 'request_company', 'DEMO Steel', '5001', '111222333', 'owner');
    const request = await newest();
    await attach(request, 'commercial_register');
    expect((await decide(dina, request, 'approved')).code).toBe('PAPERS_MISSING');
    await attach(request, 'tax_card');
    expect(await decide(dina, request, 'approved')).toMatchObject({ ok: true });

    // The second person types another name, and learns nothing about the first.
    const answer = await call(
      second,
      'request_company',
      ...['DEMO Other Name', '5001', '999888777', 'representative'],
    );
    expect(answer).toEqual({ ok: true });
    expect((await account(second)).companies).toEqual([
      {
        name: 'DEMO Other Name',
        registerNo: '5001',
        capacity: 'representative',
        state: 'pending',
        reason: null,
      },
    ]);
    expect((await account(first)).companies[0]).toMatchObject({
      name: 'DEMO Steel',
      state: 'verified',
    });
    const seen = await call<Seen>(dina, 'get_verification', await newest());
    expect(seen.company).toMatchObject({ recordName: 'DEMO Steel', otherPeople: 1 });
    const companies = await db.admin(
      `select name, tax_card_no from app.companies where commercial_register_no = '5001'`,
    );
    expect(companies).toEqual([{ name: 'DEMO Steel', tax_card_no: '111222333' }]);
  });
});

describe('the company record and the papers seen', () => {
  it('takes its facts from the first approved claim, not from the first typed one', async () => {
    const wrong = await customer();
    await call(wrong, 'request_company', 'DEMO Wrong', '6001', '111111111', 'owner');
    await decide(dina, await newest(), 'rejected', 'DEMO: not this company');
    const right = await customer();
    await call(right, 'request_company', 'DEMO Right', '6001', '222222222', 'owner');
    const request = await newest();
    await attach(request, 'commercial_register');
    await attach(request, 'tax_card');
    // A newer copy arrives after the reviewer looked.
    const seen = await papersOf(request);
    const [old] = await db.admin<{ id: string }>(
      `select id from app.documents where verification_id = $1 and kind = 'tax_card'`,
      [request],
    );
    const again = await call(
      dina,
      'begin_document_upload',
      'verification',
      request,
      'tax_card',
      old!.id,
    );
    await call(SERVER, 'register_document', again.id, 'application/pdf', 1000, SHA);
    await call(
      SERVER,
      'record_document_scan',
      again.id,
      SHA,
      'clean',
      null,
      'DEMO 1',
      '2026-12-29',
    );
    expect((await decide(dina, request, 'approved', undefined, undefined, seen)).code).toBe(
      'STALE_VERSION',
    );
    expect(await decide(dina, request, 'approved')).toMatchObject({ ok: true });
    const companies = await db.admin(
      `select name, tax_card_no from app.companies where commercial_register_no = '6001'`,
    );
    expect(companies).toEqual([{ name: 'DEMO Right', tax_card_no: '222222222' }]);
    const [named] = await db.admin(`select app.audit_record_name('verification', $1) as name`, [
      request,
    ]);
    expect(named).toEqual({ name: expect.stringMatching(/^VR-/) as unknown });
  });

  it('AT-01: one account is linked to two companies in two capacities', async () => {
    const person = await customer();
    await call(person, 'request_company', 'DEMO One', '6101', '123456789', 'owner');
    await call(person, 'request_company', 'DEMO Two', '6102', '123456789', 'employee');
    expect((await account(person)).companies).toMatchObject([
      { name: 'DEMO One', capacity: 'owner' },
      { name: 'DEMO Two', capacity: 'employee' },
    ]);
  });
});

describe('who sees what (BR-02, BR-04)', () => {
  it('keeps the customer side from staff, and the review from everyone without role.verify', async () => {
    const person = await customer();
    await call(person, 'request_role', 'referrer', 'DEMO Private', null);
    const request = await newest();
    const paper = await attach(request, 'national_id');

    for (const fn of ['my_account']) expect((await call(boss, fn)).code).toBe('FORBIDDEN');
    expect((await call(boss, 'request_role', 'referrer', 'DEMO', null)).code).toBe('FORBIDDEN');
    expect(
      (await call(boss, 'request_company', 'DEMO Co', '7001', '123456789', 'owner')).code,
    ).toBe('FORBIDDEN');

    for (const who of [amr, person, as((dina as { sub: string }).sub, 'aal1')]) {
      expect((await call(who, 'list_verifications', 'open', 1)).code).toBe('FORBIDDEN');
      expect((await call(who, 'get_verification', request)).code).toBe('FORBIDDEN');
      expect((await decide(who, request, 'approved')).code).toBe('FORBIDDEN');
    }
    // A collector is staff, and still learns nothing about the paper.
    for (const fn of ['get_document', 'open_document']) {
      expect((await call(amr, fn, paper)).code).toBe('NOT_FOUND');
      expect((await call(person, fn, paper)).code).toBe('FORBIDDEN');
    }
    expect(await call(dina, 'open_document', paper)).toMatchObject({ ok: true });

    const trail = await db.admin<{ action: string }>(
      `select distinct action from app.audit_log where record_id in ($1, $2) and result = 'ok'`,
      [request, paper],
    );
    expect(trail.map((t) => t.action).sort()).toEqual([
      'document.open',
      'document.scan',
      'document.upload',
      'verification.request',
    ]);
    const told = await db.admin(
      `select count(*)::int as n from app.notifications
       where kind = 'verification.requested' and record_id = $1`,
      [request],
    );
    // The reviewer and the executive. The collector is told nothing.
    expect(told).toEqual([{ n: 2 }]);
  });
});
