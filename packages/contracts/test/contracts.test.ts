import { describe, expect, it } from 'vitest';
import {
  formatEgp,
  normalizeEgyptianMobile,
  parsePiastres,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  sixDigits,
} from '../src';

describe('normalizeEgyptianMobile', () => {
  it.each([
    '01012345678',
    '+201012345678',
    '00201012345678',
    '201012345678',
    '1012345678',
    '010 1234-5678',
    '٠١٠١٢٣٤٥٦٧٨',
    '\u202a+20 101 234 5678\u202c',
  ])('accepts %s', (text) => expect(normalizeEgyptianMobile(text)).toBe('+201012345678'));

  it.each([
    '',
    '0101234567',
    '010123456789',
    '01312345678',
    '0225551234',
    '+966501234567',
    '0101234567a',
  ])('rejects %s', (text) => expect(normalizeEgyptianMobile(text)).toBeNull());
});

describe('money', () => {
  it.each([
    ['62500000', '625,000 ج.م'],
    ['123405', '1,234.05 ج.م'],
    ['0', '0 ج.م'],
    ['-100', '-1 ج.م'],
    ['900719925474099312345', '9,007,199,254,740,993,123.45 ج.م'],
  ])('formats %s piastres', (raw, text) => expect(formatEgp(parsePiastres(raw))).toBe(text));

  it('refuses anything that is not a whole number of piastres', () => {
    expect(() => parsePiastres('12.5')).toThrow();
    expect(() => parsePiastres('')).toThrow();
  });
});

it('reads a code typed with Arabic digits', () => {
  expect(sixDigits.parse('١٢٣ ٤٥٦')).toBe('123456');
  expect(sixDigits.safeParse('12345').success).toBe(false);
});

it('grants settlement decisions to nobody until D-03', () => {
  expect(PERMISSIONS).toContain('settlement.decide');
  expect(Object.values(ROLE_PERMISSIONS).some((g) => 'settlement.decide' in g)).toBe(false);
});
