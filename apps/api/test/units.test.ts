import { describe, expect, it } from 'vitest';
import { readEnv, readWorkerEnv } from '../src/env';
import { hmacHex, randomCode } from '../src/lib/crypto';
import { createLogger } from '../src/lib/logger';
import { testEnv } from './support';

describe('configuration', () => {
  it('refuses to print login codes outside development', () => {
    expect(() => readEnv({ ...testEnv, APP_ENV: 'production' })).toThrow(/WHATSAPP_PROVIDER/);
    expect(() => readEnv({ ...testEnv, APP_ENV: 'staging' })).toThrow(/WHATSAPP_PROVIDER/);
  });
  it('names what a chosen provider still needs, and gives the worker no login key', () => {
    const meta = { ...testEnv, WHATSAPP_PROVIDER: 'meta', EMAIL_PROVIDER: 'resend' };
    expect(() => readEnv(meta)).toThrow(/META_ACCESS_TOKEN.*RESEND_API_KEY.*META_APP_SECRET/);
    expect(() => readWorkerEnv(meta)).toThrow(/META_ACCESS_TOKEN/);
    expect(readWorkerEnv(testEnv)).not.toHaveProperty('OTP_HMAC_KEY');
    expect(() => readWorkerEnv({ ...testEnv, APP_ENV: 'production' })).toThrow(/log is for/);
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
