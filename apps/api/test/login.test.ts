import { ROLE_PERMISSIONS } from '@madar/contracts';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GOOD_TOTP, PUBLIC, STAFF, TestApi, token } from './support';

let api: TestApi;
let privacy: string;
beforeAll(async () => {
  api = await TestApi.create();
  privacy = await api.db.privacyText();
});
beforeEach(() => {
  api.sent.length = 0;
  api.logs.length = 0;
  api.answer = ({ id }) => ({ status: 'accepted', providerId: `provider-${id}` });
});

let next = 0;
const newPhone = () => `+2010000${String(++next).padStart(5, '0')}`;

describe('customer login', () => {
  it('goes from phone to a signed-in seeker', async () => {
    const browser = api.browser(PUBLIC);
    const phone = newPhone();
    const verified = await browser.login(api, phone, 'customer_login', privacy);
    expect(verified).toMatchObject({ status: 200, data: { next: 'done' } });

    const me = await browser.call('GET', '/me');
    expect(me.data).toMatchObject({ kind: 'external', phone, roles: ['seeker'], permissions: {} });
  });

  it('accepts a phone and code typed with Arabic digits', async () => {
    const browser = api.browser(PUBLIC);
    const sent = await browser.call<{ challengeId: string }>('POST', '/otp/send', {
      purpose: 'customer_login',
      phone: '٠١١٢٣٤٥٦٧٨٩',
      privacyVersionId: privacy,
    });
    const code = api.lastCode('+201123456789')!.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);
    const verified = await browser.call('POST', '/otp/verify', {
      purpose: 'customer_login',
      phone: '01123456789',
      challengeId: sent.data.challengeId,
      code,
    });
    expect(verified.status).toBe(200);
  });

  it('keeps tokens out of reach of scripts, and never returns them', async () => {
    const browser = api.browser(PUBLIC);
    const verified = await browser.login(api, newPhone(), 'customer_login', privacy);
    const session = verified.cookies.filter((c) => /access|refresh/.test(c));
    expect(session).toHaveLength(2);
    for (const cookie of session) {
      expect(cookie).toMatch(/^__Host-/);
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Secure/);
      expect(cookie).toMatch(/SameSite=Lax/);
      expect(cookie).not.toMatch(/Domain/i);
    }
    expect(JSON.stringify(verified.data)).toBe('{"next":"done"}');
  });

  it('BR-64: refuses to send a code without consent to the privacy text', async () => {
    const reply = await api
      .browser(PUBLIC)
      .call('POST', '/otp/send', { purpose: 'customer_login', phone: newPhone() });
    expect(reply).toMatchObject({ status: 422, code: 'PRIVACY_CONSENT_REQUIRED' });
    expect(api.sent).toEqual([]);
  });

  it('S8: maps the hourly limit to 429', async () => {
    const browser = api.browser(PUBLIC);
    const phone = newPhone();
    const body = { purpose: 'customer_login', phone, privacyVersionId: privacy };
    for (let i = 0; i < 3; i++)
      expect((await browser.call('POST', '/otp/send', body)).status).toBe(200);
    expect(await browser.call('POST', '/otp/send', body)).toMatchObject({
      status: 429,
      code: 'OTP_RATE_LIMITED',
    });
    expect(api.sent).toHaveLength(3);
  });

  it('names the wrong field in Arabic', async () => {
    const reply = await api
      .browser(PUBLIC)
      .call('POST', '/otp/send', { purpose: 'customer_login', phone: '123' });
    expect(reply).toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
    expect(reply.error!.fields).toEqual({ phone: 'اكتب رقم موبايل مصري صحيح، زي 01012345678' });
  });

  it('answers normally when the message provider is down, and logs no personal data', async () => {
    api.answer = ({ to }) => {
      throw new Error(`provider down for ${to}`);
    };
    const phone = newPhone();
    const reply = await api
      .browser(PUBLIC)
      .call('POST', '/otp/send', { purpose: 'customer_login', phone, privacyVersionId: privacy });
    expect(reply.status).toBe(200);
    const text = api.logs.join('\n');
    expect(text).toContain('otp.send_failed');
    expect(text).not.toContain(phone.slice(1));
  });
});

describe('staff login (BR-68)', () => {
  async function staffMember(...roles: string[]) {
    const phone = newPhone();
    const sub = await api.db.staff(phone, ...roles);
    const [account] = await api.db.admin<{ login_key: string }>(
      `select login_key from app.accounts where auth_user_id = $1`,
      [sub],
    );
    api.auth.users.set(account!.login_key, sub);
    return { phone, sub };
  }

  it('AT-68: gives no permission until the authenticator code is entered', async () => {
    const { phone } = await staffMember('finance');
    const browser = api.browser(STAFF);
    expect((await browser.login(api, phone, 'staff_login')).data).toEqual({ next: 'totp_setup' });
    expect((await browser.call('GET', '/me/permissions')).data).toEqual({});

    const setup = await browser.call<{ factorId: string }>('POST', '/staff/session/totp/setup');
    const { factorId } = setup.data;
    const wrong = await browser.call('POST', '/staff/session/totp', { code: '000000', factorId });
    expect(wrong).toMatchObject({ status: 422, code: 'TOTP_INVALID' });
    expect(
      (await browser.call('POST', '/staff/session/totp', { code: GOOD_TOTP, factorId })).status,
    ).toBe(200);
    expect((await browser.call('GET', '/me/permissions')).data).toEqual(ROLE_PERMISSIONS.finance);

    const again = api.browser(STAFF);
    expect((await again.login(api, phone, 'staff_login')).data).toEqual({ next: 'totp' });
    expect(await again.call('POST', '/staff/session/totp/setup')).toMatchObject({ status: 403 });
  });

  it('stops guessing after five authenticator codes, even with the right one', async () => {
    const { phone, sub } = await staffMember('sales');
    api.auth.factors.set(sub, [{ id: crypto.randomUUID(), verified: true }]);
    const browser = api.browser(STAFF);
    await browser.login(api, phone, 'staff_login');
    for (let i = 0; i < 5; i++)
      await browser.call('POST', '/staff/session/totp', { code: '000000' });
    expect(await browser.call('POST', '/staff/session/totp', { code: GOOD_TOTP })).toMatchObject({
      status: 429,
      code: 'SECOND_FACTOR_LOCKED',
    });
  });

  it('answers an unknown number the same way, without sending anything', async () => {
    const browser = api.browser(STAFF);
    const reply = await browser.call('POST', '/otp/send', {
      purpose: 'staff_login',
      phone: newPhone(),
    });
    expect(reply.status).toBe(200);
    expect(Object.keys(reply.data).sort()).toEqual(['challengeId', 'expiresAt']);
    expect(api.sent).toEqual([]);
  });

  it('T-10: gives staff codes only on the staff site', async () => {
    const { phone } = await staffMember('sales');
    expect(
      await api.browser(PUBLIC).call('POST', '/otp/send', { purpose: 'staff_login', phone }),
    ).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    expect(
      await api
        .browser(STAFF)
        .call('POST', '/otp/send', { purpose: 'customer_login', phone, privacyVersionId: privacy }),
    ).toMatchObject({ status: 403 });
  });

  it('locks a deactivated person out of an open session', async () => {
    const { sub } = await staffMember('executive');
    const browser = api.browser(STAFF);
    browser.jar.set('__Host-access', token({ sub, aal: 'aal2' }));
    browser.jar.set('__Host-refresh', 'r');
    expect((await browser.call('GET', '/me')).status).toBe(200);
    await api.db.admin(
      `update app.staff set active = false, deactivated_at = now()
       where account_id = (select id from app.accounts where auth_user_id = $1)`,
      [sub],
    );
    expect(await browser.call('GET', '/me')).toMatchObject({ status: 401 });
  });

  it('issues policy only for top management, with an audited refusal for others', async () => {
    const [current] = await api.db.admin<{ values: object }>(
      `select values from app.policy_versions where version_no = 1`,
    );
    const body = { values: current!.values, reason: 'تجربة' };
    const as = async (role: string) => {
      const { sub } = await staffMember(role);
      const browser = api.browser(STAFF);
      browser.jar.set('__Host-access', token({ sub, aal: 'aal2' }));
      browser.jar.set('__Host-refresh', 'r');
      return browser.call('POST', '/policy/versions', body);
    };
    expect(await as('sales_manager')).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(await as('executive')).toMatchObject({ status: 200, data: { versionNo: 2 } });
    const refused = await api.db.admin(
      `select 1 from app.audit_log where action = 'policy.issue' and result = 'refused'`,
    );
    expect(refused).toHaveLength(1);
  });
});

describe('session', () => {
  it('renews once per refresh token, then signs out cleanly', async () => {
    const browser = api.browser(PUBLIC);
    await browser.login(api, newPhone(), 'customer_login', privacy);
    const old = browser.jar.get('__Host-refresh')!;
    expect((await browser.call('POST', '/session/refresh')).status).toBe(200);
    expect(browser.jar.get('__Host-refresh')).not.toBe(old);

    expect((await browser.call('POST', '/session/logout')).status).toBe(200);
    expect([...browser.jar.keys()]).toEqual(['__Host-device']);
    expect(api.auth.signedOut).toHaveLength(1);
    expect(await browser.call('GET', '/me')).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(await browser.call('POST', '/session/refresh')).toMatchObject({ status: 401 });
  });

  it('separates an expired session from a missing one', async () => {
    const browser = api.browser(PUBLIC);
    browser.jar.set('__Host-access', token({ sub: crypto.randomUUID(), exp: 1 }));
    browser.jar.set('__Host-refresh', 'r');
    expect(await browser.call('GET', '/me')).toMatchObject({
      status: 401,
      code: 'SESSION_EXPIRED',
    });
  });
});

describe('request protection (T-18)', () => {
  const body = { purpose: 'customer_login', phone: '01000000000' };

  it.each([
    ['another origin', { origin: 'https://evil.example' }],
    ['the staff site', { origin: STAFF }],
    ['a plain form', { 'x-madar-client': '' }],
  ])('rejects a write from %s', async (_name, headers) => {
    const reply = await api
      .browser(PUBLIC)
      .call('POST', '/otp/send', body, headers as Record<string, string>);
    expect(reply).toMatchObject({ status: 403, code: 'ORIGIN_REJECTED' });
  });

  it('refuses a JSON body far larger than any form', async () => {
    const reply = await api
      .browser(PUBLIC)
      .call('POST', '/otp/send', { phone: '1'.repeat(200_000) });
    expect(reply).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
  });

  it('serves no other hostname', async () => {
    expect(
      await api.browser('http://other.localhost:4300').call('GET', '/reference'),
    ).toMatchObject({ status: 404 });
  });

  it('hides internal errors behind a request number', async () => {
    const reply = await api.browser(PUBLIC).call('POST', '/otp/verify', undefined);
    expect(reply.status).toBeLessThan(500);
    const broken = api.browser(PUBLIC);
    broken.jar.set('__Host-access', token({ sub: 'not-a-uuid' }));
    broken.jar.set('__Host-refresh', 'r');
    const failed = await broken.call('GET', '/me');
    expect(failed).toMatchObject({ status: 500, code: 'INTERNAL' });
    expect(JSON.stringify(failed.error)).not.toMatch(/uuid|syntax/);
    expect(api.logs.join()).toContain(failed.error!.requestId);
  });
});

describe('reference data', () => {
  it('lists the launch areas and the current privacy text', async () => {
    const browser = api.browser(PUBLIC);
    const { data } = await browser.call<{ areas: { nameAr: string }[]; privacyVersionId: string }>(
      'GET',
      '/reference',
    );
    expect(data.areas.map((a) => a.nameAr).sort()).toEqual(
      ['التجمع الخامس', 'العاشر من رمضان', 'مدينة نصر'].sort(),
    );
    expect(data.privacyVersionId).toBe(privacy);
    expect((await browser.call('GET', '/content/privacy/current')).data).toMatchObject({
      versionNo: 1,
      body: 'DEMO',
    });
    expect((await browser.call('GET', '/content/privacy/9')).status).toBe(404);
    expect((await browser.call('GET', '/content/terms/current')).status).toBe(404);
  });
});
