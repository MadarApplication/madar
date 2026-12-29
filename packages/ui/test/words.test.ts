import { expect, it } from 'vitest';
import { ar } from '../src/text/ar';
import { en } from '../src/text/en';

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

it('has every word in both languages, and no Arabic in the English ones', () => {
  expect(texts(en).map(([path]) => path)).toEqual(texts(ar).map(([path]) => path));
  expect(texts(en).filter(([, text]) => !text.trim() || /\p{Script=Arabic}/u.test(text))).toEqual(
    [],
  );
});
