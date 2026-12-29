import { totp } from '@madar/database/testing';
import type { OutgoingMessage } from '@madar/messaging';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { readEnv } from '../src/env';
import { supabaseAuth, supabaseDatabase } from '../src/gateways/supabase';
import { createLogger } from '../src/lib/logger';
import { Browser, PUBLIC, STAFF, testEnv } from '../test/support';

/**
 * Pass criteria of ADR-004, and everything the embedded database cannot show, against a real
 * Supabase. Run on a freshly reset database: `supabase db reset`, then `pnpm test:supabase`.
 */
const env = readEnv({
  ...testEnv,
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
});
const sent: OutgoingMessage[] = [];
const logs: string[] = [];
const app = createApp({
  env,
  log: createLogger((_level, line) => logs.push(line)),
  sms: {
    id: 'sms',
    send: (m) => {
      sent.push(m);
      return Promise.resolve({ status: 'accepted', providerId: 'x' });
    },
  },
  database: ({ requestId }) => supabaseDatabase(env, requestId),
  auth: ({ clientIp }) => supabaseAuth(env, clientIp),
});
const api = {
  async fetch(request: Request) {
    const work: Promise<unknown>[] = [];
    const response = await app.fetch(
      request,
      {},
      {
        waitUntil: (w: Promise<unknown>) => void work.push(w),
        passThroughOnException() {},
        props: {},
      },
    );
    await Promise.all(work);
    return response;
  },
  lastCode: (phone: string) => /\d{6}/.exec(sent.findLast((m) => m.to === phone)?.body ?? '')?.[0],
};
const browser = (origin: string) => new Browser(api, origin, '203.0.113.7');
const db = supabaseDatabase(env, 'real-test');
const auth = supabaseAuth(env, '203.0.113.7');
const newPhone = () => `+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

const direct = (path: string, key: string, init: RequestInit = {}) =>
  fetch(`${env.SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: key, 'content-type': 'application/json', ...(init.headers as object) },
  });

let privacy: string;
const issue = (phone: string, id: string) =>
  db.asService<{ ok: boolean; code?: string }>('issue_otp', {
    p_challenge_id: id,
    p_purpose: 'customer_login',
    p_phone: phone,
    p_code_hmac: 'a'.repeat(64),
    p_key_id: 'test',
    p_device_hash: crypto.randomUUID(),
    p_ip_hash: crypto.randomUUID(),
    p_channel: 'sms',
    p_cost_piastres: 1,
    p_privacy_version_id: privacy,
  });
const verify = (phone: string, id: string, letter: string) =>
  db.asService<{ ok: boolean; code?: string }>('verify_login_otp', {
    p_challenge_id: id,
    p_purpose: 'customer_login',
    p_phone: phone,
    p_code_hmac: letter.repeat(64),
  });

beforeAll(async () => {
  const text = await db.asVisitor<{ id: string }>('content', { p_kind: 'privacy' });
  privacy = text.id;
});

describe('customer', () => {
  const phone = newPhone();
  const visitor = browser(PUBLIC);

  it('logs in, renews the session and logs out', async () => {
    expect(
      (await visitor.login(api, phone, 'customer_login', privacy)).data,
      logs.join('\n'),
    ).toEqual({
      next: 'done',
    });
    expect((await visitor.call('GET', '/me')).data).toMatchObject({
      kind: 'external',
      roles: ['seeker'],
    });
    const old = visitor.jar.get('__Host-refresh');
    expect((await visitor.call('POST', '/session/refresh')).status).toBe(200);
    expect(visitor.jar.get('__Host-refresh')).not.toBe(old);
    const last = visitor.jar.get('__Host-refresh')!;
    expect((await visitor.call('POST', '/session/logout')).status).toBe(200);
    expect(await auth.refresh(last)).toBeNull();
  });

  it('logs in 50 times in a row as the same person', async () => {
    const again = browser(PUBLIC);
    await again.login(api, phone, 'customer_login', privacy);
    const { accountId } = (await again.call<{ accountId: string }>('GET', '/me')).data;
    const users = new Set<string>();
    const tokens = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const session = await auth.openSession(accountId);
      users.add(session.authUserId);
      tokens.add(session.refreshToken);
    }
    expect([users.size, tokens.size]).toEqual([1, 50]);
  });
});

describe('staff', () => {
  // The only way in on an empty system. One person is enough for every check here.
  const phone = newPhone();
  const staff = browser(STAFF);
  let secret: string;

  it('gives nothing before the second factor, and everything after it', async () => {
    expect(
      await db.asService('bootstrap_first_executive', { p_phone: phone, p_name: 'DEMO' }),
    ).toMatchObject({
      ok: true,
    });
    expect((await staff.login(api, phone, 'staff_login')).data, logs.join('\n')).toEqual({
      next: 'totp_setup',
    });
    expect((await staff.call('GET', '/me/permissions')).data).toEqual({});
    const refused = await db.asUser<{ code: string }>(
      staff.jar.get('__Host-access')!,
      'issue_policy_version',
      { p_values: {}, p_reason: 'should be refused' },
    );
    expect(refused.code).toBe('FORBIDDEN');

    const startSetup = () =>
      staff.call<{ factorId: string; secret: string; qrCode: string }>(
        'POST',
        '/staff/session/totp/setup',
      );
    // Three abandoned setups must not lock the person out.
    for (let i = 0; i < 3; i++) {
      expect((await startSetup()).status, logs.join('\n')).toBe(200);
    }
    const setup = await startSetup();
    expect(setup.status, logs.join('\n')).toBe(200);
    expect(setup.data.qrCode).toMatch(/^data:image\/svg\+xml/);
    secret = setup.data.secret;
    const { factorId } = setup.data;
    expect(
      (await staff.call('POST', '/staff/session/totp', { code: '000000', factorId })).code,
    ).toBe('TOTP_INVALID');
    const right = await staff.call('POST', '/staff/session/totp', { code: totp(secret), factorId });
    expect(right.status, logs.join('\n')).toBe(200);
    expect(Object.keys((await staff.call('GET', '/me/permissions')).data).length).toBeGreaterThan(
      10,
    );
  });

  it('keeps the second factor after renewal, and asks for it at the next login', async () => {
    await staff.call('POST', '/session/refresh');
    expect((await staff.call('GET', '/me')).data).toMatchObject({ secondFactor: true });
    const other = browser(STAFF);
    expect((await other.login(api, phone, 'staff_login')).data).toEqual({ next: 'totp' });
    expect((await other.call('GET', '/me/permissions')).data).toEqual({});
    expect((await other.call('POST', '/staff/session/totp/setup')).status).toBe(403);
  });

  it('kept the refusal in the audit log, readable only after the second factor', async () => {
    const read = (key: string) =>
      direct(
        '/rest/v1/audit_log?result=eq.refused&select=action,request_id',
        env.SUPABASE_PUBLISHABLE_KEY,
        {
          headers: { authorization: `Bearer ${key}`, 'accept-profile': 'api' },
        },
      );
    const rows = await (await read(staff.jar.get('__Host-access')!)).json();
    expect(rows).toContainEqual({ action: 'policy.issue', request_id: 'real-test' });
    expect(await db.asService('seal_audit_log')).toMatchObject({ ok: true });
    expect(await db.asService('verify_audit_log')).toBeNull();
  });

  describe('management by a second executive (BR-62)', () => {
    const second = browser(STAFF);
    const secondPhone = newPhone();
    const access = (b: Browser) => b.jar.get('__Host-access')!;
    const addApp = async (b: Browser) => {
      const setup = await b.call<{ factorId: string; secret: string }>(
        'POST',
        '/staff/session/totp/setup',
      );
      expect(setup.status, logs.join('\n')).toBe(200);
      const { factorId } = setup.data;
      const raised = await b.call('POST', '/staff/session/totp', {
        code: totp(setup.data.secret),
        factorId,
      });
      expect(raised.status, logs.join('\n')).toBe(200);
    };
    const idOf = async (b: Browser, of: string) =>
      (await b.call<{ staff: { id: string; phone: string }[] }>('GET', '/staff')).data.staff.find(
        (s) => s.phone === of,
      )!.id;

    it('adds the second executive', async () => {
      const added = await staff.call('POST', '/staff', {
        phone: secondPhone,
        name: 'DEMO Second',
        roles: ['executive'],
        areaIds: [],
      });
      expect(added.status, logs.join('\n')).toBe(200);
      const login = await second.login(api, secondPhone, 'staff_login');
      expect(login.data).toEqual({ next: 'totp_setup' });
      await addApp(second);
    });

    it('resets a lost authenticator: old sessions die, and the next login adds a new one', async () => {
      const [oldAccess, oldRefresh] = [access(staff), staff.jar.get('__Host-refresh')!];
      const { sub } = JSON.parse(atob(oldAccess.split('.')[1]!)) as { sub: string };
      const id = await idOf(second, phone);
      const reset = await second.call('POST', `/staff/${id}/authenticator/reset`);
      expect(reset.status, logs.join('\n')).toBe(200);
      expect(logs.join('\n')).not.toContain('staff.login_not_removed');

      expect((await staff.call('GET', '/me')).code).toBe('UNAUTHENTICATED');
      expect(await db.asUser(oldAccess, 'me')).toBeNull();
      expect(await auth.refresh(oldRefresh)).toBeNull();
      const gone = await direct(`/auth/v1/admin/users/${sub}`, env.SUPABASE_SECRET_KEY);
      expect(gone.status).toBe(404);

      const login = await staff.login(api, phone, 'staff_login');
      expect(login.data, logs.join('\n')).toEqual({ next: 'totp_setup' });
      await addApp(staff);
    });

    it('never lets two executives remove each other, 20 rounds', async () => {
      const people = [
        { browser: staff, id: await idOf(staff, phone) },
        { browser: second, id: await idOf(staff, secondPhone) },
      ] as const;
      const setRoles = async (by: Browser, target: string, roles: string[]) => {
        const { staff: list } = await db.asUser<{ staff?: { id: string; version: number }[] }>(
          access(by),
          'list_staff',
        );
        const version = list?.find((s) => s.id === target)?.version ?? 0;
        return () =>
          db.asUser<{ ok: boolean; code?: string }>(access(by), 'update_staff', {
            p_staff: target,
            p_version: version,
            p_name: 'DEMO Executive',
            p_roles: roles,
            p_areas: [],
          });
      };
      for (let round = 0; round < 20; round++) {
        const [one, two] = people;
        const attempts = await Promise.all([
          setRoles(one.browser, two.id, ['finance']),
          setRoles(two.browser, one.id, ['finance']),
        ]);
        const [first, other] = await Promise.all(attempts.map((run) => run()));
        expect([first!.ok, other!.ok].filter(Boolean)).toHaveLength(1);
        expect((first!.ok ? other : first)!.code).toBe('FORBIDDEN');
        const [winner, loser] = first!.ok ? [one, two] : [two, one];
        expect((await (await setRoles(winner.browser, loser.id, ['executive']))()).ok).toBe(true);
      }
    });

    it('D-11: gives a number to a customer or an employee, never both, 20 rounds', async () => {
      for (let round = 0; round < 20; round++) {
        const [contested, id] = [newPhone(), crypto.randomUUID()];
        await issue(contested, id);
        const [login, added] = await Promise.all([
          verify(contested, id, 'a'),
          db.asUser<{ ok: boolean; code?: string }>(access(staff), 'create_staff', {
            p_phone: contested,
            p_name: 'DEMO Contested',
            p_roles: ['finance'],
            p_areas: [],
          }),
        ]);
        expect([login.ok, added.ok].filter(Boolean)).toHaveLength(1);
        if (!added.ok) expect(added.code).toBe('PHONE_IN_USE');
      }
    });

    it('T-17: deactivation ends the session on every path', async () => {
      const [token, refresh] = [access(second), second.jar.get('__Host-refresh')!];
      const id = await idOf(staff, secondPhone);
      expect((await staff.call('POST', `/staff/${id}/deactivate`)).status).toBe(200);
      expect(await db.asUser(token, 'me')).toBeNull();
      expect(await db.asUser(token, 'current_policy')).toBeNull();
      expect(await auth.refresh(refresh)).toBeNull();
    });

    const find = async (id: string) =>
      (
        await staff.call<{ staff: { id: string; version: number; phone: string }[] }>(
          'GET',
          '/staff',
        )
      ).data.staff.find((s) => s.id === id)!;

    it('D-27: a former employee returns, and an employee changes number, each with a new login', async () => {
      const id = await idOf(staff, secondPhone);
      const [returned, changed] = [newPhone(), newPhone()];
      const back = await staff.call('POST', `/staff/${id}/reopen`, {
        version: (await find(id)).version,
        phone: returned,
        name: 'DEMO Second',
        roles: ['finance'],
        areaIds: [],
      });
      expect(back.status, logs.join('\n')).toBe(200);
      const login = await second.login(api, returned, 'staff_login');
      expect(login.data, logs.join('\n')).toEqual({ next: 'totp_setup' });
      await addApp(second);

      const [token, refresh] = [access(second), second.jar.get('__Host-refresh')!];
      const { sub } = JSON.parse(atob(token.split('.')[1]!)) as { sub: string };
      const change = await staff.call('POST', `/staff/${id}/phone`, {
        version: (await find(id)).version,
        phone: changed,
      });
      expect(change.status, logs.join('\n')).toBe(200);
      expect(logs.join('\n')).not.toContain('staff.login_not_removed');
      expect(await db.asUser(token, 'me')).toBeNull();
      expect(await auth.refresh(refresh)).toBeNull();
      const gone = await direct(`/auth/v1/admin/users/${sub}`, env.SUPABASE_SECRET_KEY);
      expect(gone.status).toBe(404);

      sent.length = 0;
      await browser(STAFF).call('POST', '/otp/send', { purpose: 'staff_login', phone: returned });
      expect(sent).toHaveLength(0);
      const again = await second.login(api, changed, 'staff_login');
      expect(again.data, logs.join('\n')).toEqual({ next: 'totp_setup' });
    });

    it('D-27: a new work number goes to the employee or to a customer, never both, 20 rounds', async () => {
      const id = (
        await staff.call<{ staff: { id: string; name: string }[] }>('GET', '/staff')
      ).data.staff.find((s) => s.name === 'DEMO Second')!.id;
      for (let round = 0; round < 20; round++) {
        const [contested, challenge] = [newPhone(), crypto.randomUUID()];
        await issue(contested, challenge);
        const { version } = await find(id);
        const [login, moved] = await Promise.all([
          verify(contested, challenge, 'a'),
          db.asUser<{ ok: boolean; code?: string }>(access(staff), 'change_staff_phone', {
            p_staff: id,
            p_version: version,
            p_phone: contested,
          }),
        ]);
        expect([login.ok, moved.ok].filter(Boolean)).toHaveLength(1);
        if (!moved.ok) expect(moved.code).toBe('PHONE_IN_USE');
        expect((await find(id)).phone === contested).toBe(moved.ok);
      }
    });
  });
});

describe('going around our API', () => {
  const key = env.SUPABASE_PUBLISHABLE_KEY;

  it('finds no table, and no server function', async () => {
    const table = await direct('/rest/v1/contacts', key, { headers: { 'accept-profile': 'app' } });
    expect(table.status).toBe(406);
    for (const fn of [
      'issue_otp',
      'verify_login_otp',
      'bootstrap_first_executive',
      'seal_audit_log',
    ]) {
      const reply = await direct(`/rest/v1/rpc/${fn}`, key, {
        method: 'POST',
        body: '{}',
        headers: { 'content-profile': 'api' },
      });
      expect(reply.status, fn).toBeGreaterThanOrEqual(400);
    }
    const audit = await direct('/rest/v1/audit_log', key, { headers: { 'accept-profile': 'api' } });
    expect(audit.status).toBe(401);
  });

  it('cannot create an account or ask Supabase for a code', async () => {
    const post = (path: string, body: object) =>
      direct(`/auth/v1${path}`, key, { method: 'POST', body: JSON.stringify(body) });
    expect((await post('/signup', { email: 'a@example.com', password: 'long-enough-1' })).ok).toBe(
      false,
    );
    expect((await post('/signup', {})).ok).toBe(false);
    expect((await post('/otp', { phone: newPhone() })).ok).toBe(false);
    expect((await post('/otp', { email: 'b@example.com', create_user: true })).ok).toBe(false);
  });
});

describe('races, with real parallel connections', () => {
  it('CC-08: counts at most three wrong codes, 50 rounds', async () => {
    for (let round = 0; round < 50; round++) {
      const [phone, id] = [newPhone(), crypto.randomUUID()];
      expect((await issue(phone, id)).ok).toBe(true);
      const replies = await Promise.all(Array.from({ length: 6 }, () => verify(phone, id, 'b')));
      expect(replies.filter((r) => r.code === 'OTP_INVALID')).toHaveLength(2);
      expect((await verify(phone, id, 'a')).ok).toBe(false);
    }
  });

  it('lets one right code open one login, 50 rounds', async () => {
    for (let round = 0; round < 50; round++) {
      const [phone, id] = [newPhone(), crypto.randomUUID()];
      await issue(phone, id);
      const replies = await Promise.all(Array.from({ length: 4 }, () => verify(phone, id, 'a')));
      expect(replies.filter((r) => r.ok)).toHaveLength(1);
    }
  });

  it('sends three codes at most to one phone, however many arrive together', async () => {
    for (let round = 0; round < 20; round++) {
      const phone = newPhone();
      const replies = await Promise.all(
        Array.from({ length: 8 }, () => issue(phone, crypto.randomUUID())),
      );
      expect(replies.filter((r) => r.ok)).toHaveLength(3);
    }
  });
});
