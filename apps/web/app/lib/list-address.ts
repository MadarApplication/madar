'use client';
import type { Sort } from '@madar/ui';
import { useSearchParams } from 'next/navigation';
import { useCallback } from 'react';

/**
 * The state of a list lives in the address, so that a view can be shared and "back" returns to it.
 * Anyone can type an address, so every value is checked against what the list really offers.
 */
export interface ListState {
  search: string;
  sort: Sort;
  page: number;
  /** The chosen values of each filter. Empty means no filter. */
  filters: Record<string, string[]>;
}

export function readList(
  params: URLSearchParams,
  offers: { sorts: readonly string[]; filters: Record<string, readonly string[]> },
): ListState {
  const asked = params.get('sort') ?? '';
  const descending = asked.startsWith('-');
  const key = descending ? asked.slice(1) : asked;
  const known = offers.sorts.includes(key);
  const page = Number(params.get('page'));
  return {
    search: params.get('q') ?? '',
    sort: known ? { key, descending } : { key: offers.sorts[0] ?? '', descending: false },
    page: Number.isInteger(page) && page > 0 ? page : 1,
    filters: Object.fromEntries(
      Object.entries(offers.filters).map(([name, allowed]) => [
        name,
        (params.get(name) ?? '').split(',').filter((v) => allowed.includes(v)),
      ]),
    ),
  };
}

type Changes = Record<string, string | string[] | null>;

/** The record that is open beside a list. */
const RECORDS = ['person', 'request', 'viewing', 'property', 'entry'];

/** A change of anything except the page or the open record starts again from the first page. */
export function writeList(current: URLSearchParams, changes: Changes): URLSearchParams {
  const next = new URLSearchParams(current);
  if (Object.keys(changes).some((k) => k !== 'page' && !RECORDS.includes(k))) next.delete('page');
  for (const [name, value] of Object.entries(changes)) {
    const text = Array.isArray(value) ? value.join(',') : value;
    if (text) next.set(name, text);
    else next.delete(name);
  }
  return next;
}

/** Changes the address in place. Nothing is loaded, and "back" still leaves the list. */
export function useAddress() {
  const params = useSearchParams();
  const change = useCallback((changes: Changes) => {
    const query = writeList(new URLSearchParams(window.location.search), changes).toString();
    window.history.replaceState(
      // Not `history.state`: the router takes that for its own write and does not tell the page.
      null,
      '',
      `${window.location.pathname}${query && `?${query}`}`,
    );
  }, []);
  return [params, change] as const;
}

export const sortParam = ({ key, descending }: Sort) => `${descending ? '-' : ''}${key}`;

/**
 * For a list that the API sends whole, such as the staff of one company. A long list is sorted and
 * paged by the server instead. A page past the end shows the last one.
 */
export function sortAndPage<Row>(
  rows: Row[],
  { sort, page }: Pick<ListState, 'sort' | 'page'>,
  valueOf: (row: Row, key: string) => string | number,
  pageSize: number,
  locale: string,
) {
  const compare = new Intl.Collator(locale, { numeric: true }).compare;
  const sorted = rows
    .map((row) => ({ row, value: valueOf(row, sort.key) }))
    .sort((a, b) => {
      const order =
        typeof a.value === 'number' && typeof b.value === 'number'
          ? a.value - b.value
          : compare(String(a.value), String(b.value));
      return sort.descending ? -order : order;
    })
    .map(({ row }) => row);
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const shown = Math.min(page, last);
  return { page: shown, rows: sorted.slice((shown - 1) * pageSize, shown * pageSize) };
}
