import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestDatabase } from './harness';

const CUSTOMER = '+201111111111';
const STAFF = '+201222222222';
const GOOD = 'a'.repeat(64);
const BAD = 'b'.repeat(64);

let db: TestDatabase;
let privacy: string;

beforeEach(async () => {
  db = await TestDatabase.create();
  privacy = await db.privacyText();
  await db.staff(STAFF, 'coordinator');
});

interface Result {
  ok: boolean;
  code?: string;
  deliver?: boolean;
  attemptsLeft?: number;
  accountId?: string;
}

async function send(
  phone: string,
  purpose: string,
  over: { device?: string; ip?: string; cost?: number; privacy?: string | null } = {},
) {
  const id = randomUUID();
  const [row] = await db.as<{ r: Result }>(
    { role: 'service_role' },
    `select api.issue_otp($1, $2, $3, $4, 'k1', $5, $6, 'whatsapp', $7, $8) as r`,
    [
      id,
      purpose,
      phone,
      GOOD,
      over.device ?? randomUUID(),
      over.ip ?? randomUUID(),
      over.cost ?? 30,
      over.privacy === undefined ? (purpose === 'customer_login' ? privacy : null) : over.privacy,
    ],
  );
  return { id, ...row!.r };
}

async function verify(id: string, phone: string, purpose: string, hmac: string) {
  const [row] = await db.as<{ r: Result }>(
    { role: 'service_role' },
    `select api.verify_login_otp($1, $2, $3, $4) as r`,
    [id, purpose, phone, hmac],
  );
  return row!.r;
}

describe('customer login', () => {
  it('AT-64: needs the current privacy text before anything is stored', async () => {
    expect(await send(CUSTOMER, 'customer_login', { privacy: null })).toMatchObject({
      code: 'PRIVACY_CONSENT_REQUIRED',
    });
    expect(await send(CUSTOMER, 'customer_login', { privacy: randomUUID() })).toMatchObject({
      code: 'PRIVACY_CONSENT_REQUIRED',
    });
    expect(await db.admin(`select 1 from app.otp_challenges`)).toEqual([]);
  });

  it('AT-03: creates one account with a consent record, and reuses it next time', async () => {
    const first = await send(CUSTOMER, 'customer_login');
    const a = await verify(first.id, CUSTOMER, 'customer_login', GOOD);
    const second = await send(CUSTOMER, 'customer_login');
    const b = await verify(second.id, CUSTOMER, 'customer_login', GOOD);
    expect(a.ok).toBe(true);
    expect(b.accountId).toBe(a.accountId);
    expect(await db.admin(`select purpose from app.privacy_consents`)).toHaveLength(2);
    expect(await db.admin(`select role from app.account_roles`)).toEqual([{ role: 'seeker' }]);
  });

  it('AT-15: allows three attempts, then even the right code fails', async () => {
    const { id } = await send(CUSTOMER, 'customer_login');
    expect(await verify(id, CUSTOMER, 'customer_login', BAD)).toMatchObject({
      code: 'OTP_INVALID',
      attemptsLeft: 2,
    });
    expect(await verify(id, CUSTOMER, 'customer_login', BAD)).toMatchObject({
      code: 'OTP_INVALID',
      attemptsLeft: 1,
    });
    expect(await verify(id, CUSTOMER, 'customer_login', BAD)).toMatchObject({
      code: 'OTP_EXHAUSTED',
    });
    expect(await verify(id, CUSTOMER, 'customer_login', GOOD)).toMatchObject({
      code: 'OTP_EXHAUSTED',
    });
  });

  it('AT-15: expires after five minutes and works only once', async () => {
    const late = await send(CUSTOMER, 'customer_login');
    expect(
      await db.admin(
        `select extract(epoch from expires_at - created_at)::int as seconds from app.otp_challenges`,
      ),
    ).toEqual([{ seconds: 300 }]);
    await db.admin(`update app.otp_challenges set expires_at = now() where id = $1`, [late.id]);
    expect(await verify(late.id, CUSTOMER, 'customer_login', GOOD)).toMatchObject({
      code: 'OTP_EXPIRED',
    });

    const used = await send(CUSTOMER, 'customer_login');
    expect((await verify(used.id, CUSTOMER, 'customer_login', GOOD)).ok).toBe(true);
    expect((await verify(used.id, CUSTOMER, 'customer_login', GOOD)).ok).toBe(false);
  });

  it('cancels the previous code when a new one is sent', async () => {
    const old = await send(CUSTOMER, 'customer_login');
    await send(CUSTOMER, 'customer_login');
    expect(await verify(old.id, CUSTOMER, 'customer_login', GOOD)).toMatchObject({
      code: 'OTP_EXPIRED',
    });
  });

  it('does not accept a code for another purpose or phone', async () => {
    const { id } = await send(CUSTOMER, 'customer_login');
    expect((await verify(id, CUSTOMER, 'staff_login', GOOD)).ok).toBe(false);
    expect((await verify(id, '+201333333333', 'customer_login', GOOD)).ok).toBe(false);
  });
});

describe('limits (BR-15, 66)', () => {
  it('S8: stops at three codes per phone per hour', async () => {
    for (let i = 0; i < 3; i++) expect((await send(CUSTOMER, 'customer_login')).ok).toBe(true);
    expect(await send(CUSTOMER, 'customer_login')).toMatchObject({ code: 'OTP_RATE_LIMITED' });
  });

  it('S8: stops one device and one address that try many phones', async () => {
    for (let i = 0; i < 6; i++)
      await send(`+2010000000${10 + i}`, 'customer_login', { device: 'd' });
    expect(await send('+201000000099', 'customer_login', { device: 'd' })).toMatchObject({
      code: 'OTP_RATE_LIMITED',
    });
    for (let i = 0; i < 60; i++) await send(`+2012000000${10 + i}`, 'customer_login', { ip: 'i' });
    expect(await send('+201200000099', 'customer_login', { ip: 'i' })).toMatchObject({
      code: 'OTP_RATE_LIMITED',
    });
  });

  it('AT-66: an empty public budget raises one alert and never blocks staff login', async () => {
    expect((await send(CUSTOMER, 'customer_login', { cost: 49_990 })).ok).toBe(true);
    expect(await send('+201555555555', 'customer_login')).toMatchObject({
      code: 'MESSAGE_CAP_REACHED',
    });
    expect(await send('+201555555556', 'customer_login')).toMatchObject({
      code: 'MESSAGE_CAP_REACHED',
    });
    expect(await send(STAFF, 'staff_login')).toMatchObject({ ok: true, deliver: true });
    const alerts = await db.admin<{ topic: string }>(`select topic from app.outbox order by id`);
    expect(alerts.map((a) => a.topic)).toEqual([
      'alert.message_cap_near',
      'alert.message_cap_reached',
    ]);
  });
});

describe('staff login', () => {
  it('answers an unknown number exactly like a real one, but sends nothing', async () => {
    const real = await send(STAFF, 'staff_login');
    const fake = await send(CUSTOMER, 'staff_login');
    expect(real.deliver).toBe(true);
    expect(fake).toMatchObject({ ok: true, deliver: false });
    const guess = async (id: string, phone: string) => verify(id, phone, 'staff_login', BAD);
    for (let i = 0; i < 4; i++) {
      expect(await guess(fake.id, CUSTOMER)).toEqual(await guess(real.id, STAFF));
    }
  });

  it('BR-02: a staff number never becomes a customer account', async () => {
    const attempt = await send(STAFF, 'customer_login');
    expect(attempt.deliver).toBe(false);
    // Even the right code counts as a wrong guess, and nothing is written about the person.
    expect(await verify(attempt.id, STAFF, 'customer_login', GOOD)).toMatchObject({
      code: 'OTP_INVALID',
      attemptsLeft: 2,
    });
    expect(await db.admin(`select 1 from app.privacy_consents`)).toEqual([]);
  });

  it('refuses a code sent just before the person was deactivated', async () => {
    const { id } = await send(STAFF, 'staff_login');
    await db.admin(`update app.staff set active = false, deactivated_at = now()`);
    expect((await verify(id, STAFF, 'staff_login', GOOD)).ok).toBe(false);
  });
});

describe('account linking', () => {
  it('never moves an account to another login', async () => {
    const { id } = await send(CUSTOMER, 'customer_login');
    const { accountId } = await verify(id, CUSTOMER, 'customer_login', GOOD);
    const [one, two] = [randomUUID(), randomUUID()];
    const [account] = await db.admin<{ login_key: string }>(
      `select login_key from app.accounts where id = $1`,
      [accountId],
    );
    const link = async (user: string, key = account!.login_key) =>
      (
        await db.as<{ r: unknown }>(
          { role: 'service_role' },
          `select api.link_auth_user($1, $2, $3) as r`,
          [accountId, key, user],
        )
      )[0]!.r;
    // A login that began before the key changed, for example before an authenticator reset.
    expect(await link(randomUUID(), randomUUID())).toEqual({ ok: false, authUserId: null });
    expect(await link(one)).toEqual({ ok: true, authUserId: one });
    expect(await link(two)).toEqual({ ok: true, authUserId: one });
  });

  it('bootstraps one executive and then refuses', async () => {
    const empty = await TestDatabase.create();
    const run = async () =>
      (
        await empty.as<{ r: Result }>(
          { role: 'service_role' },
          `select api.bootstrap_first_executive('+201999999999', 'DEMO') as r`,
        )
      )[0]!.r;
    expect((await run()).ok).toBe(true);
    expect(await run()).toMatchObject({ code: 'STAFF_EXISTS' });
    expect(await empty.admin(`select role from app.staff_roles`)).toEqual([{ role: 'executive' }]);
  });
});

describe('second factor (BR-68)', () => {
  const call = async (sub: string, aal: 'aal1' | 'aal2', fn: string) =>
    (await db.as<{ r: Result }>({ role: 'authenticated', sub, aal }, `select api.${fn}() as r`))[0]!
      .r;

  it('locks after five attempts, and only a real success clears the count', async () => {
    const sub = await db.staff('+201234567890', 'sales');
    for (let i = 0; i < 5; i++)
      expect(await call(sub, 'aal1', 'begin_second_factor')).toEqual({ ok: true });
    expect(await call(sub, 'aal1', 'begin_second_factor')).toMatchObject({
      code: 'SECOND_FACTOR_LOCKED',
    });
    expect(await call(sub, 'aal1', 'complete_second_factor')).toMatchObject({ code: 'FORBIDDEN' });
    expect(await call(sub, 'aal1', 'begin_second_factor')).toMatchObject({
      code: 'SECOND_FACTOR_LOCKED',
    });
    expect(await call(sub, 'aal2', 'complete_second_factor')).toEqual({ ok: true });
    expect(await call(sub, 'aal1', 'begin_second_factor')).toEqual({ ok: true });
  });
});
