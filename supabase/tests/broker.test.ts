import { beforeAll, describe, expect, it } from 'vitest';
import { type Caller, TestDatabase } from './harness';

// Module 4.6: the broker portal (BR-32, 35, 36; D-106, D-108).

interface Result {
  ok: boolean;
  code?: string;
  id: string | null;
  [key: string]: unknown;
}
interface Portal extends Result {
  properties: {
    id: string;
    refNo: string;
    representation: string;
    state: string;
    published: boolean;
    canUpload: boolean;
    name: string | null;
  }[];
  requests: Record<string, unknown>[];
  deals: unknown[];
}
interface Waiting extends Result {
  requests: { id: string; brokerName: string; property: string }[];
}

const SERVER: Caller = { role: 'service_role' };
const HMAC = 'c'.repeat(64);

let db: TestDatabase;
let area: string;
let dina: string;
let sales: Caller;
let serial = 0;

beforeAll(async () => {
  db = await TestDatabase.create();
  const [row] = await db.admin<{ id: string }>(
    `select id from app.areas where code = '10th-of-ramadan'`,
  );
  area = row!.id;
  dina = await db.staff('+201000000201', 'system_reviewer');
  const mona = await db.staff('+201000000202', 'sales');
  await db.areas(mona, '10th-of-ramadan');
  sales = { role: 'authenticated', sub: mona, aal: 'aal2' };
});

async function call<T = Result>(caller: Caller, fn: string, ...args: unknown[]): Promise<T> {
  const list = args.map((_, i) => `$${i + 1}`).join(', ');
  const values = args.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
  return (await db.as<{ r: T }>(caller, `select api.${fn}(${list}) as r`, values))[0]!.r;
}

const phone = () => `+2011500${String(++serial).padStart(5, '0')}`;

async function customer(number = phone()) {
  const [row] = await db.admin<{ sub: string; account: string; contact: string }>(
    `with c as (insert into app.contacts (phone_e164, name) values ($1, 'DEMO Person') returning id)
     insert into app.accounts (contact_id, kind, auth_user_id)
     select id, 'external', gen_random_uuid() from c
     returning auth_user_id as sub, id as account, contact_id as contact`,
    [number],
  );
  const caller: Caller = { role: 'authenticated', sub: row!.sub, aal: 'aal1' };
  return { caller, phone: number, account: row!.account, contact: row!.contact };
}

/** A broker whose register paper a reviewer approved, until the day given. */
async function broker(until = '2030-01-01') {
  const person = await customer();
  await db.admin(`insert into app.account_roles (account_id, role) values ($1, 'broker')`, [
    person.account,
  ]);
  await db.admin(
    `with r as (insert into app.verification_requests (account_id, subject, claimed_name,
         registration_no)
       values ($1, 'broker', 'DEMO Broker', 'DEMO-REG-9') returning id)
     insert into app.verification_decisions (request_id, verdict, expires_on, decided_by)
     select r.id, 'approved', $2, s.id from r, app.staff s
       join app.accounts a on a.id = s.account_id where a.auth_user_id = $3`,
    [person.account, until, dina],
  );
  return person;
}

const form = (ownerPhone: string, change: object = {}) => ({
  type: 'warehouse',
  areaId: area,
  name: 'DEMO Broker Warehouse',
  landM2: null,
  specs: {},
  buildings: null,
  ownerName: 'DEMO Owner',
  ownerPhone,
  ownerInformed: true,
  measures: {
    area_m2: 400,
    height_m: null,
    power_kva: null,
    loading_doors: null,
    frontage_m: null,
  },
  offers: [{ operation: 'rent', price: '9500000' }],
  ...change,
});
const add = (caller: Caller, owner: string, change: object = {}, key = crypto.randomUUID()) =>
  call(caller, 'broker_add_property', key, form(owner, change));
const portal = (caller: Caller) => call<Portal>(caller, 'broker_portal');
const waiting = (caller: Caller) => call<Waiting>(caller, 'owner_representations');

async function code(owner: { phone: string }) {
  const id = crypto.randomUUID();
  const issued = await call(
    SERVER,
    'issue_otp',
    id,
    'representation',
    owner.phone,
    HMAC,
    'k1',
    `${++serial}`.padStart(64, '0'),
    `${serial}`.padStart(64, '1'),
    'whatsapp',
    0,
  );
  expect(issued).toMatchObject({ ok: true, deliver: true });
  return id;
}
const answer = (
  caller: Caller,
  id: string,
  agree: boolean,
  challenge: string | null = null,
  hmac: string | null = null,
) => call(caller, 'owner_answer_representation', id, agree, challenge, hmac);

/** One broker, one owner with an account, and one property waiting for the owner. */
async function waitingProperty() {
  const who = await broker();
  const owner = await customer();
  const made = await add(who.caller, owner.phone);
  expect(made).toMatchObject({ ok: true });
  const request = (await waiting(owner.caller)).requests[0]!;
  return { who, owner, property: made.id!, request };
}

describe('AT-35: only a registered broker (BR-32)', () => {
  it('refuses everyone else, and a broker whose registration has ended', async () => {
    const plain = await customer();
    const expired = await broker('2026-01-01');
    for (const person of [plain, expired]) {
      expect((await portal(person.caller)).code).toBe('FORBIDDEN');
      expect((await add(person.caller, phone())).code).toBe('FORBIDDEN');
    }
    expect((await portal(sales)).code).toBe('FORBIDDEN');
  });
});

describe('a broker adds a property (BR-35)', () => {
  it('asks the owner at once and shows where it stands', async () => {
    const { who, owner, property, request } = await waitingProperty();
    expect(request).toMatchObject({ brokerName: 'DEMO Broker' });
    // The owner is told who asks and the kind and area, and nothing the broker typed.
    expect(JSON.stringify(request)).not.toContain('DEMO Broker Warehouse');
    expect((await portal(who.caller)).properties).toMatchObject([
      { id: property, representation: 'waiting', state: 'received', canUpload: true },
    ]);
    const [message] = await db.admin<{ recipient: string; params: Record<string, string> }>(
      `select recipient, params from app.messages
       where type = 'owner_representation' and record_id = $1`,
      [property],
    );
    expect(message!.recipient).toBe(owner.phone);
    expect(message!.params.broker).toBe('DEMO Broker');
  });

  it('keeps the broker and the owner lists apart', async () => {
    const { who, property } = await waitingProperty();
    const mine = await call<{ submissions: unknown[] } & Result>(who.caller, 'owner_submissions');
    expect(mine.submissions).toEqual([]);
    const other = await broker();
    expect((await portal(other.caller)).properties).toEqual([]);
    expect((await call(other.caller, 'owner_begin_upload', property, 'photo')).code).toBe(
      'NOT_FOUND',
    );
    expect(await call(who.caller, 'owner_begin_upload', property, 'photo')).toMatchObject({
      ok: true,
    });
  });

  it('refuses the broker’s own number and an owner who was not told', async () => {
    const who = await broker();
    expect((await add(who.caller, who.phone)).code).toBe('BROKER_IS_OWNER');
    expect((await add(who.caller, phone(), { ownerInformed: false })).code).toBe(
      'OWNER_NOT_INFORMED',
    );
  });

  it('answers a number the team must handle without saying why, and keeps nothing', async () => {
    const who = await broker();
    const staffNumber = '+201000000202';
    const held = await add(who.caller, staffNumber);
    expect(held).toEqual({ ok: true, id: null });
    expect((await portal(who.caller)).properties).toEqual([]);
    const [count] = await db.admin<{ n: number }>(
      `select count(*)::int as n from app.messages where recipient = $1`,
      [staffNumber],
    );
    expect(count!.n).toBe(0);
  });

  it('answers a faulty form alike for a clean number and one the team holds', async () => {
    const who = await broker();
    await db.admin(
      `insert into app.prospects (ref_no, kind, state, referrer_contact_id, type_id, area_id,
           owner_name, owner_phone)
         select 'REF-DEMO-2', 'referral', 'new', $1, t.id, $2, 'DEMO', '+201158888888'
         from app.property_types t where t.code = 'warehouse'`,
      [who.contact, area],
    );
    for (const number of [phone(), '+201158888888', '+201000000202']) {
      for (const fault of [{ areaId: crypto.randomUUID() }, { offers: [] }, { ownerName: null }]) {
        expect((await add(who.caller, number, fault)).code).toBe('INVALID_PROPERTY');
      }
    }
    expect(await add(who.caller, '+201158888888')).toEqual({ ok: true, id: null });
    const [left] = await db.admin<{ n: number }>(
      `select count(*)::int as n from app.properties where added_by_account = $1`,
      [who.account],
    );
    expect(left!.n).toBe(0);
  });

  it('counts held forms against the day', async () => {
    const who = await broker();
    for (let i = 0; i < 5; i++) {
      expect(await add(who.caller, '+201000000202')).toEqual({ ok: true, id: null });
    }
    expect((await add(who.caller, phone())).code).toBe('RATE_LIMITED');
  });

  it('writes to one owner twice a day at most, and counts what one broker sends', async () => {
    const owner = phone();
    for (const expected of [false, false, true]) {
      const who = await broker();
      expect((await add(who.caller, owner)).id === null).toBe(expected);
    }
    const busy = await broker();
    for (let i = 0; i < 5; i++) expect(await add(busy.caller, phone())).toMatchObject({ ok: true });
    expect((await add(busy.caller, phone())).code).toBe('RATE_LIMITED');
  });

  it('answers a repeated form once', async () => {
    const who = await broker();
    const owner = phone();
    const key = crypto.randomUUID();
    const first = await add(who.caller, owner, {}, key);
    expect(await add(who.caller, owner, {}, key)).toEqual(first);
    expect((await portal(who.caller)).properties).toHaveLength(1);
  });
});

describe('the owner answers (BR-35)', () => {
  it('takes a yes only with a code sent to their number, and only once', async () => {
    const { who, owner, request } = await waitingProperty();
    expect((await answer(owner.caller, request.id, true)).code).toBe('OTP_INVALID');
    const challenge = await code(owner);
    expect((await answer(owner.caller, request.id, true, challenge, 'd'.repeat(64))).code).toBe(
      'OTP_INVALID',
    );
    const stranger = await customer();
    expect((await answer(stranger.caller, request.id, true, challenge, HMAC)).code).toBe(
      'NOT_FOUND',
    );
    expect(await answer(owner.caller, request.id, true, challenge, HMAC)).toMatchObject({
      ok: true,
    });
    expect((await answer(owner.caller, request.id, true, challenge, HMAC)).code).toBe('NOT_FOUND');
    expect((await waiting(owner.caller)).requests).toEqual([]);
    expect((await portal(who.caller)).properties[0]).toMatchObject({
      representation: 'confirmed',
    });
  });

  it('forgets a code after three wrong guesses', async () => {
    const { owner, request } = await waitingProperty();
    const challenge = await code(owner);
    const wrong = () => answer(owner.caller, request.id, true, challenge, 'd'.repeat(64));
    await wrong();
    await wrong();
    expect((await wrong()).code).toBe('OTP_EXHAUSTED');
    expect((await answer(owner.caller, request.id, true, challenge, HMAC)).code).toBe(
      'OTP_EXHAUSTED',
    );
  });

  it('takes a no without a code, and the broker stops adding to it', async () => {
    const { who, owner, property, request } = await waitingProperty();
    expect(await answer(owner.caller, request.id, false)).toMatchObject({ ok: true });
    expect((await portal(who.caller)).properties[0]).toMatchObject({
      representation: 'declined',
      canUpload: false,
    });
    expect((await call(who.caller, 'owner_begin_upload', property, 'photo')).code).toBe(
      'NOT_FOUND',
    );
  });

  it('takes the word from WhatsApp too, and tells the team of the area', async () => {
    const { who, owner, property } = await waitingProperty();
    const [message] = await db.admin<{ id: string }>(
      `select id from app.messages where type = 'owner_representation' and record_id = $1`,
      [property],
    );
    await db.admin(
      `insert into app.message_replies (provider_id, sender, sender_id, message_id, body, at)
       values ($1, $2, $2, $3, 'موافق', now())`,
      [crypto.randomUUID(), owner.phone, message!.id],
    );
    expect((await portal(who.caller)).properties[0]).toMatchObject({
      representation: 'confirmed',
    });
    const [told] = await db.admin<{ n: number }>(
      `select count(*)::int as n from app.notifications
       where kind = 'representation.answered' and record_id = $1`,
      [property],
    );
    expect(told!.n).toBeGreaterThan(0);
  });

  it('stops counting when the broker’s registration ends or the number changes', async () => {
    const { who, owner, property, request } = await waitingProperty();
    await answer(owner.caller, request.id, true, await code(owner), HMAC);
    const confirmed = async () =>
      (
        await db.admin<{ ok: boolean }>(`select app.representation_confirmed($1) as ok`, [property])
      )[0]!.ok;
    expect(await confirmed()).toBe(true);
    await db.admin(
      `insert into app.verification_requests (account_id, subject, claimed_name, registration_no)
       values ($1, 'broker', 'DEMO Broker', 'DEMO-REG-10')`,
      [who.account],
    );
    expect(await confirmed()).toBe(false);
    expect((await portal(who.caller)).code).toBe('FORBIDDEN');
  });
});

describe('a later yes to another broker', () => {
  it('ends the earlier broker’s standing and what they are told', async () => {
    const { who, owner, property, request } = await waitingProperty();
    await answer(owner.caller, request.id, true, await code(owner), HMAC);
    const second = await broker();
    const manager = await db.staff('+201000000204', 'sales_manager');
    const asked = await call(
      { role: 'authenticated', sub: manager, aal: 'aal2' },
      'send_representation',
      property,
      'DEMO Second',
      second.phone,
      'DEMO-REG-3',
    );
    expect(asked).toMatchObject({ ok: true });
    const next = (await waiting(owner.caller)).requests[0]!;
    await answer(owner.caller, next.id, true, await code(owner), HMAC);
    expect((await portal(who.caller)).properties[0]).toMatchObject({
      representation: 'ended',
      state: null,
      photos: null,
      name: null,
      canUpload: false,
    });
    expect((await portal(second.caller)).properties[0]).toMatchObject({
      representation: 'confirmed',
      state: 'received',
    });
  });
});

describe('D-108: staff ask only for a verified broker', () => {
  it('refuses a broker with no verified registration', async () => {
    const who = await broker();
    const made = await add(who.caller, phone());
    const manager = await db.staff('+201000000203', 'sales_manager');
    const ask = (broker: string) =>
      call(
        { role: 'authenticated', sub: manager, aal: 'aal2' },
        'send_representation',
        made.id,
        'DEMO Other',
        broker,
        'DEMO-REG-2',
      );
    expect((await ask(phone())).code).toBe('BROKER_NOT_VERIFIED');
  });
});

describe('what a referrer sees of their referrals (BR-33, 34)', () => {
  it('shows their own only, and nothing about the owner', async () => {
    const person = await customer();
    await db.admin(
      `insert into app.prospects (ref_no, kind, state, referrer_contact_id, type_id, area_id,
           owner_name, owner_phone)
         select 'REF-DEMO-1', 'referral', 'new', $1, t.id, $2, 'DEMO Hidden', '+201159999999'
         from app.property_types t where t.code = 'warehouse'`,
      [person.contact, area],
    );
    const mine = await call<{ referrals: object[] } & Result>(person.caller, 'my_referrals');
    expect(mine).toMatchObject({ ok: true, broker: false });
    expect(mine.referrals).toMatchObject([{ refNo: 'REF-DEMO-1', state: 'received' }]);
    expect(JSON.stringify(mine)).not.toMatch(/Hidden|201159999999/);
    const other = await customer();
    expect(
      (await call<{ referrals: object[] } & Result>(other.caller, 'my_referrals')).referrals,
    ).toEqual([]);
  });
});
