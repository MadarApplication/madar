import { describe, expect, it } from 'vitest';
import { toCsv } from '../app/components/csv';

describe('the file for a spreadsheet', () => {
  it('keeps a text that looks like a formula as text, and amounts as numbers', () => {
    const csv = toCsv([['=1+1', '+20', '@x', '-12.50', 'اسم "مستعار"', 'a,b']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.slice(1)).toBe(`"'=1+1","'+20","'@x","-12.50","اسم ""مستعار""","a,b"\r\n`);
  });
});
