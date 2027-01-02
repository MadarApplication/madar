import { render } from '@madar/messaging';
import { describe, expect, it, vi } from 'vitest';
import { channelsOf } from '../src/channels';
import { readEnv, readWorkerEnv } from '../src/env';
import { hmacHex, randomCode } from '../src/lib/crypto';
import { createLogger } from '../src/lib/logger';
import { testEnv } from './support';

describe('configuration', () => {
  it('refuses to print login codes outside development', () => {
    expect(() => readEnv({ ...testEnv, APP_ENV: 'production' })).toThrow(/WHATSAPP_PROVIDER/);
    expect(() => readEnv({ ...testEnv, APP_ENV: 'staging' })).toThrow(/WHATSAPP_PROVIDER/);
    const preview = {
      ...testEnv,
      APP_ENV: 'staging',
      MESSAGE_ALLOW_LIST: '+201000000001',
      TURNSTILE_SITE_KEY: 'site',
      TURNSTILE_SECRET: 'secret',
    };
    expect(readEnv(preview).WHATSAPP_PROVIDER).toBe('log');
    expect(() => readEnv({ ...preview, APP_ENV: 'production' })).toThrow(/log is never/);
  });
  it('names what a chosen provider still needs, and gives the worker no login key', () => {
    const meta = { ...testEnv, WHATSAPP_PROVIDER: 'meta', EMAIL_PROVIDER: 'resend' };
    expect(() => readEnv(meta)).toThrow(/META_ACCESS_TOKEN.*RESEND_API_KEY.*META_APP_SECRET/);
    expect(() => readWorkerEnv(meta)).toThrow(/META_ACCESS_TOKEN/);
    expect(readWorkerEnv(testEnv)).not.toHaveProperty('OTP_HMAC_KEY');
    expect(() => readWorkerEnv({ ...testEnv, APP_ENV: 'production' })).toThrow(/log is never/);
  });
  it('lets a real provider reach only the listed people outside production', async () => {
    const meta = { WHATSAPP_PROVIDER: 'meta', META_PHONE_NUMBER_ID: '1', META_ACCESS_TOKEN: 'x' };
    expect(() => readWorkerEnv({ ...testEnv, ...meta })).toThrow(/MESSAGE_ALLOW_LIST/);
    const env = readWorkerEnv({
      ...testEnv,
      ...meta,
      MESSAGE_ALLOW_LIST: '+201000000000, me@example.com',
    });
    expect(env.MESSAGE_ALLOW_LIST).toEqual(['+201000000000', 'me@example.com']);

    const calls: string[] = [];
    vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
      calls.push(init.body);
      return Promise.resolve(Response.json({ messages: [{ id: 'w1' }] }));
    });
    const { whatsapp } = channelsOf(env, () => undefined);
    const content = render('login_code', 'whatsapp', { code: '123456' });
    const to = (phone: string) => whatsapp.send({ id: 'x', to: phone, content });
    expect(await to('+201123456789')).toMatchObject({ status: 'failed', retryable: false });
    expect(calls).toEqual([]);
    expect(await to('+201000000000')).toEqual({ status: 'accepted', providerId: 'w1' });
    vi.unstubAllGlobals();
  });
  it('prints a staging code only for a listed number (D-116)', async () => {
    const env = readWorkerEnv({
      ...testEnv,
      APP_ENV: 'staging',
      MESSAGE_ALLOW_LIST: '+201000000000',
    });
    const lines: string[] = [];
    const { whatsapp } = channelsOf(env, (line) => lines.push(line));
    const content = render('login_code', 'whatsapp', { code: '123456' });
    await whatsapp.send({ id: 'x', to: '+201123456789', content });
    expect(lines).toEqual([]);
    await whatsapp.send({ id: 'y', to: '+201000000000', content });
    expect(lines.join()).toContain('123456');
  });
  it('refuses a cloud database in development', () => {
    expect(() => readEnv({ ...testEnv, SUPABASE_URL: 'https://abc.supabase.co' })).toThrow(
      /local Supabase/,
    );
  });
  it('refuses one hostname for both sites, and never shows a secret in the error', () => {
    expect(() => readEnv({ ...testEnv, STAFF_BASE_URL: testEnv.PUBLIC_BASE_URL })).toThrow(
      /hostname/,
    );
    expect(() => readEnv({ ...testEnv, OTP_HMAC_KEY: 'too-short-secret' })).toThrow(
      expect.not.objectContaining({ message: expect.stringContaining('too-short-secret') }),
    );
  });
});

it('hides phones, codes and tokens in logs', () => {
  const lines: string[] = [];
  createLogger((_l, line) => lines.push(line))('info', 'x', {
    phone: '+201012345678',
    reason: new Error('failed for 01012345678'),
    nested: { accessToken: 'abc', code: '123456' },
    errorCode: 'OTP_INVALID',
  });
  expect(lines[0]).not.toMatch(/2010|0101|abc|123456/);
  expect(lines[0]).toContain('OTP_INVALID');
});

it('matches a published HMAC-SHA-256 test vector', async () => {
  expect(await hmacHex('Jefe', 'what do ya want for nothing?')).toBe(
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  );
});

it('makes six-digit codes, leading zeros included', () => {
  const codes = Array.from({ length: 2000 }, randomCode);
  expect(codes.every((c) => /^\d{6}$/.test(c))).toBe(true);
  expect(codes.some((c) => c.startsWith('0'))).toBe(true);
  expect(new Set(codes).size).toBeGreaterThan(1950);
});
