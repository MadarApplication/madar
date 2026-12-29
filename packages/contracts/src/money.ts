declare const piastres: unique symbol;
/** An amount in piastres. A separate type, so that pounds cannot be passed by mistake. */
export type Piastres = bigint & { readonly [piastres]: true };

/** Reads the string form used in JSON. Amounts never travel as numbers. */
export function parsePiastres(text: string): Piastres {
  if (!/^-?\d+$/.test(text)) throw new TypeError(`Not an amount in piastres: ${text}`);
  return BigInt(text) as Piastres;
}

/** "625,000", or "1,234.05" when there are piastres. The currency is added by whoever shows it. */
export function formatPounds(amount: Piastres): string {
  const value: bigint = amount;
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const pounds = (abs / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  const rest = abs % 100n;
  return `${sign}${pounds}${rest ? `.${rest.toString().padStart(2, '0')}` : ''}`;
}
