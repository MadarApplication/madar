import { describe, expect, it } from 'vitest';
import {
  formatPounds,
  normalizeEgyptianMobile,
  parsePiastres,
  PERMISSIONS,
  readNumber,
  readPounds,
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
    ['62500000', '625,000'],
    ['123405', '1,234.05'],
    ['0', '0'],
    ['-100', '-1'],
    ['900719925474099312345', '9,007,199,254,740,993,123.45'],
  ])('formats %s piastres', (raw, text) => expect(formatPounds(parsePiastres(raw))).toBe(text));

  it('refuses anything that is not a whole number of piastres', () => {
    expect(() => parsePiastres('12.5')).toThrow();
    expect(() => parsePiastres('')).toThrow();
  });
});

it('reads a code typed with Arabic digits', () => {
  expect(sixDigits.parse('١٢٣ ٤٥٦')).toBe('123456');
  expect(sixDigits.safeParse('12345').success).toBe(false);
});

it('D-03: only top management decides a settlement', () => {
  expect(PERMISSIONS).toContain('settlement.decide');
  const holders = Object.entries(ROLE_PERMISSIONS).filter(([, g]) => 'settlement.decide' in g);
  expect(holders.map(([role]) => role)).toEqual(['executive']);
});

describe('what a person types as a number', () => {
  it.each([
    ['95000', '9500000'],
    ['٩٥٬٠٠٠', '9500000'],
    [' 1,250,000.5 ', '125000050'],
    ['٠٫٠٥', '5'],
    ['0', '0'],
  ])('reads %j pounds as %s piastres', (typed, piastres) => {
    expect(readPounds(typed)).toBe(piastres);
  });
  it.each(['', '-5', '1.234', '1.2.3', '5e3', '95 ألف', '99999999999999'])(
    'refuses %j as an amount',
    (typed) => expect(readPounds(typed)).toBeNull(),
  );
  it('reads a measure, or says that it is not one', () => {
    expect(readNumber('١٬٢٠٠٫٥')).toBe(1200.5);
    for (const typed of ['', '-1', '1e3', '12م', 'NaN']) expect(readNumber(typed)).toBeNaN();
  });
});
