import { toLatinDigits } from './digits';

declare const piastres: unique symbol;
/** An amount in piastres. A separate type, so that pounds cannot be passed by mistake. */
export type Piastres = bigint & { readonly [piastres]: true };

/** Reads the string form used in JSON. Amounts never travel as numbers. */
export function parsePiastres(text: string): Piastres {
  if (!/^-?\d+$/.test(text)) throw new TypeError(`Not an amount in piastres: ${text}`);
  return BigInt(text) as Piastres;
}

/** What a person typed, in pounds and in any digits. Returns piastres as text, or null. */
export function readPounds(text: string): string | null {
  const plain = plainNumber(text);
  const [, pounds, rest = ''] = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(plain) ?? [];
  return pounds === undefined ? null : BigInt(pounds + rest.padEnd(2, '0')).toString();
}
/** A measure as a person typed it. NaN when it is not a number. */
export function readNumber(text: string): number {
  const plain = plainNumber(text);
  return /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : Number.NaN;
}
/** Without the marks between thousands, in Latin digits. */
const plainNumber = (text: string) =>
  toLatinDigits(text)
    .replace(/[\s,٬]/g, '')
    .replace('٫', '.');

/** "625,000", or "1,234.05" when there are piastres. The currency is added by whoever shows it. */
export function formatPounds(amount: Piastres): string {
  const value: bigint = amount;
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const pounds = (abs / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  const rest = abs % 100n;
  return `${sign}${pounds}${rest ? `.${rest.toString().padStart(2, '0')}` : ''}`;
}
