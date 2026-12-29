import { expect, it } from 'vitest';
import { readList, sortAndPage, sortParam, writeList } from '../app/lib/list-address';

const offers = { sorts: ['name', 'app'], filters: { role: ['sales', 'finance'] } };
const read = (query: string) => readList(new URLSearchParams(query), offers);

it('reads a list from its address', () => {
  expect(read('q=mona&sort=-app&page=2&role=sales,finance')).toEqual({
    search: 'mona',
    sort: { key: 'app', descending: true },
    page: 2,
    filters: { role: ['sales', 'finance'] },
  });
});

it('falls back when an address asks for what the list does not offer', () => {
  const plain = {
    search: '',
    sort: { key: 'name', descending: false },
    page: 1,
    filters: { role: [] },
  };
  expect(read('')).toEqual(plain);
  for (const page of ['0', '-3', '1.5', 'x', '1e999']) expect(read(`page=${page}`)).toEqual(plain);
  expect(read('sort=-salary&role=owner,__proto__')).toEqual(plain);
});

it('goes back to the first page when the list changes, and stays when only a record opens', () => {
  const now = new URLSearchParams('page=3&q=mona');
  expect(writeList(now, { role: ['sales'] }).toString()).toBe('q=mona&role=sales');
  expect(writeList(now, { person: '7' }).toString()).toBe('page=3&q=mona&person=7');
  expect(writeList(now, { q: '', page: null }).toString()).toBe('');
  expect(now.toString()).toBe('page=3&q=mona');
});

it('writes a sort the way it reads it', () => {
  for (const sort of [
    { key: 'app', descending: true },
    { key: 'app', descending: false },
  ]) {
    expect(read(`sort=${sortParam(sort)}`).sort).toEqual(sort);
  }
});

it('sorts by language and by number, and never shows a page past the end', () => {
  const rows = ['ياسر', 'أحمد', 'منى', 'باسم'];
  const show = (page: number, descending = false) =>
    sortAndPage(rows, { sort: { key: '', descending }, page }, (r) => r, 3, 'ar');
  expect(show(1).rows).toEqual(['أحمد', 'باسم', 'منى']);
  expect(show(1, true).rows).toEqual(['ياسر', 'منى', 'باسم']);
  expect(show(99)).toEqual({ page: 2, rows: ['ياسر'] });
  const numbers = sortAndPage(
    [10, 9, 100],
    { sort: { key: '', descending: false }, page: 1 },
    (n) => n,
    5,
    'en',
  );
  expect(numbers.rows).toEqual([9, 10, 100]);
  expect(
    sortAndPage([], { sort: { key: '', descending: false }, page: 4 }, String, 5, 'en'),
  ).toEqual({
    page: 1,
    rows: [],
  });
});
