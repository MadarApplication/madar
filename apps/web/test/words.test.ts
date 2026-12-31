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

const folder = new URL('../../../supabase/migrations/', import.meta.url);
const sql = readdirSync(folder)
  .map((file) => readFileSync(new URL(file, folder), 'utf8'))
  .join('\n');

/** The codes one migration puts into a table, so that a new one cannot be forgotten here. */
function seeded(table: string): string[] {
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

describe('the audit log', () => {
  const unnamed = (codes: string[], list: 'actions' | 'reasons') =>
    codes.filter((code) => !ar.audit[list][code] || !en.audit[list][code]);

  it('has words for every action that the database writes', () => {
    // Permissions, tables and alerts look the same, but are never written to the log.
    const permissions =
      /(?:has_permission|allowed_in|staff_with|may_see_lead|may_see_deal|permission_scope)\('[^']+'|(?<=, p_(?:lead|viewing), )'[a-z_.]+'|(?<=p_deal, p_version, )'[a-z_.]+'|p_permission text default '[a-z_.]+'|'agreement\.void'|'privacy\.manage'|permission = '[a-z_.]+'|(?:then|else) 'property\.review_\w+'|'property\.source_approve'|\('[a-z._]+',\s*'\{|hashtextextended\('[^']+'|(?<=refuse_consent_command\('[a-z_.]+', p_property, )'[a-z_.]+'/g;
    const actions = sql
      .replace(permissions, '')
      .matchAll(/'((?!app\.|request\.|alert\.|queue\.)[a-z_]+\.[a-z_]+)'/g);
    // Notices have words of their own, except where one shares its name with an action.
    const notices = Object.keys(ar.notifications.kinds);
    const names = [...new Set([...actions].map((m) => m[1]!))].filter((n) => !notices.includes(n));
    expect(names).toContain('staff.create');
    expect(names).toContain('document.open');
    expect(unnamed(names, 'actions')).toEqual([]);
  });
  it('has words for every notice that the database sends', () => {
    const sent = [...sql.matchAll(/app\.notify\(([^;]*);/g)].flatMap((m) =>
      [
        ...m[1]!
          // Who is told is named by a permission, which looks like a kind of notice.
          .replace(/staff_with\('[^']+'/g, '')
          .matchAll(
            /'((?:property|source|document|consent|agreement|representation|deal)\.[a-z_]+)'/g,
          ),
      ].map((n) => n[1]!),
    );
    const alerts = [...sql.matchAll(/app\.emit\('(alert\.[a-z_]+)'/g)].map((m) => m[1]!);
    const kinds = [...sent, ...alerts].filter((k) => !/^property\.review_|source_approve/.test(k));
    expect(kinds).toContain('property.verified');
    expect(kinds).toContain('alert.message_failed');
    expect(kinds.filter((k) => !ar.notifications.kinds[k] || !en.notifications.kinds[k])).toEqual(
      [],
    );
  });
  it('has words for every reason of a refusal', () => {
    const refusals = [...sql.matchAll(/app\.refuse\(([^;]*);/g)].map((m) => m[1]!);
    const codes = refusals.flatMap((text) =>
      [...text.matchAll(/'([A-Z_]{3,})'/g)].map((m) => m[1]!),
    );
    expect(codes).toContain('FORBIDDEN');
    expect(codes).toContain('DOCUMENT_BLOCKED');
    expect(unnamed(codes, 'reasons')).toEqual([]);
  });
});

it('finds a field message again from its Arabic text', () => {
  for (const [key, message] of Object.entries(FIELD_MESSAGES)) {
    expect(fieldMessageOf(message)).toBe(key);
  }
  expect(fieldMessageOf('something else')).toBeUndefined();
});
