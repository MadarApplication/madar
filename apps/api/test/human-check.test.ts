import { referenceResponse } from '@madar/contracts';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readEnv } from '../src/env';
import { turnstile } from '../src/gateways/turnstile';
import { addStaff, PUBLIC, STAFF, testEnv, TestApi } from './support';

const keys = { TURNSTILE_SITE_KEY: 'site-test', TURNSTILE_SECRET: 'secret-test' };
const GUARDED = [
  '/otp/send',
  '/public/requests',
  '/public/listings/any/viewing-requests',
  '/public/referrals',
];

let api: TestApi;
beforeAll(async () => {
  api = await TestApi.create({ ...testEnv, ...keys });
  await addStaff(api, '+201000000001', 'executive');
});
afterEach(() => vi.unstubAllGlobals());

const post = (path: string, token?: string, site = PUBLIC) =>
  api.browser(site).call('POST', path, {}, token ? { 'x-turnstile-token': token } : {});

describe('the check on public forms (T-09, T-11)', () => {
  it.each(GUARDED)('%s refuses without a token or with a bad one, before reading', async (path) => {
    expect(await post(path)).toMatchObject({ status: 403, code: 'HUMAN_CHECK_FAILED' });
    expect((await post(path, 'robot')).code).toBe('HUMAN_CHECK_FAILED');
    // Past the check, the empty body is what stops it.
    expect((await post(path, 'person')).code).toBe('VALIDATION_FAILED');
  });

  it('does not stand in the way of staff sign-in', async () => {
    const reply = await api
      .browser(STAFF)
      .call('POST', '/otp/send', { purpose: 'staff_login', phone: '01000000001' });
    expect(reply.status).toBe(200);
  });

  it('lets people through while Cloudflare cannot be asked, and says so', async () => {
    const usual = api.human;
    api.human = () => Promise.resolve('unavailable');
    expect((await post('/public/requests', 'person')).code).toBe('VALIDATION_FAILED');
    expect((await post('/public/requests')).code).toBe('HUMAN_CHECK_FAILED');
    expect(api.logs.join('\n')).toContain('human_check.unavailable');
    api.human = usual;
  });

  it('gives the screens the public key only', async () => {
    const reply = await api.browser(PUBLIC).call('GET', '/reference');
    expect(referenceResponse.parse(reply.data).humanCheckSiteKey).toBe('site-test');
    expect(JSON.stringify(reply.data)).not.toContain('secret-test');
  });

  it('believes Cloudflare only about a token made on our own site', async () => {
    const answer = (body: object, status = 200) =>
      vi.stubGlobal('fetch', () => Promise.resolve(Response.json(body, { status })));
    const check = turnstile('s', 'madar.example');
    answer({ success: true, hostname: 'madar.example' });
    expect(await check.verify('t', '203.0.113.1')).toBe('passed');
    answer({ success: true, hostname: 'elsewhere.example' });
    expect(await check.verify('t', null)).toBe('failed');
    answer({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    expect(await check.verify('t', null)).toBe('failed');
    answer({ success: false, 'error-codes': ['internal-error'] });
    expect(await check.verify('t', null)).toBe('unavailable');
    answer({}, 500);
    expect(await check.verify('t', null)).toBe('unavailable');
    expect(await check.verify('x'.repeat(3000), null)).toBe('failed');
  });

  it('will not start outside development without both keys', () => {
    const staging = {
      ...testEnv,
      APP_ENV: 'staging',
      MESSAGE_ALLOW_LIST: '+201000000001',
    };
    expect(() => readEnv(staging)).toThrow('TURNSTILE_SECRET');
    expect(() => readEnv({ ...staging, ...keys })).not.toThrow();
    expect(() => readEnv({ ...testEnv, TURNSTILE_SITE_KEY: 'site' })).toThrow('TURNSTILE_SECRET');
  });
});
