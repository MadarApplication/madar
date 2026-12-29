import { readdirSync, readFileSync } from 'node:fs';
import { FIELD_MESSAGES, fieldMessageOf } from '@madar/contracts';
import { describe, expect, it } from 'vitest';
import { ar } from '../app/i18n/ar';
import { en } from '../app/i18n/en';

/** Every text in a catalogue. A text that takes values is called with something of each kind. */
function texts(node: unknown, path = ''): [path: string, text: string][] {
  if (typeof node === 'string') return [[path, node]];
  if (typeof node === 'function') {
    const call = node as (...values: unknown[]) => string;
    return [[path, call(...Array.from({ length: call.length }, (_, i) => i + 2))]];
  }
  return Object.entries(node as object).flatMap(([key, value]) =>
    texts(value, path ? `${path}.${key}` : key),
  );
}

/** The codes one migration puts into a table, so that a new one cannot be forgotten here. */
function seeded(table: string): string[] {
  const folder = new URL('../../../supabase/migrations/', import.meta.url);
  const sql = readdirSync(folder)
    .map((file) => readFileSync(new URL(file, folder), 'utf8'))
    .join('\n');
  const rows = new RegExp(`insert into (?:\\w+\\.)?${table}\\b[^;]*?values([^;]*);`, 'i').exec(sql);
  return [...(rows?.[1] ?? '').matchAll(/\(\s*'([a-z0-9-]+)'/g)].map((m) => m[1]!);
}

describe('the English catalogue', () => {
  it('has no Arabic left in it', () => {
    expect(texts(en).filter(([, text]) => /\p{Script=Arabic}/u.test(text))).toEqual([]);
  });
  it('has the same entries as the Arabic one, and none is empty', () => {
    const lists = /^(areas|propertyTypes)\./;
    const names = (catalogue: unknown) =>
      texts(catalogue)
        .map(([path]) => path)
        .filter((path) => !lists.test(path))
        .sort();
    expect(names(en)).toEqual(names(ar));
    expect(texts(en).filter(([, text]) => !text.trim())).toEqual([]);
  });
  it.each([
    ['areas', en.areas],
    ['property_types', en.propertyTypes],
  ])('names every code the database starts with in %s', (table, names) => {
    const codes = seeded(table);
    expect(codes.length).toBeGreaterThan(2);
    expect(codes.filter((code) => !names[code])).toEqual([]);
  });
});

it('finds a field message again from its Arabic text', () => {
  for (const [key, message] of Object.entries(FIELD_MESSAGES)) {
    expect(fieldMessageOf(message)).toBe(key);
  }
  expect(fieldMessageOf('something else')).toBeUndefined();
});
