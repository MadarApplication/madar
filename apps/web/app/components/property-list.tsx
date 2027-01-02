'use client';
import { PROPERTY_SORTS, PROPERTY_STATES, propertyPage, type PropertyRow } from '@madar/contracts';
import {
  Button,
  ClearFilters,
  type Column,
  ColumnsMenu,
  DataTable,
  EmptyState,
  ErrorState,
  FilterChip,
  Ltr,
  Money,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  SearchField,
  SortMenu,
  StatusTag,
  Toolbar,
} from '@madar/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MapPinPlus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAreaName, useFailureText, useTypeName, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { readList, sortParam, useAddress } from '../lib/list-address';
import { usePreference } from '../lib/preference';
import { HOLDS_PROPERTIES, showNumber, STATE_TONES, usePropertyNames } from './property-view';
import { useMe } from './staff-shell';
import { useReference } from './staff-view';

const PAGE_SIZE = 20;

/** The value once it has stopped changing, so that a word typed in a search is one request. */
function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 250);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** The list, or with `waiting` only what the person can act on now. The API filters, sorts and pages. */
export function PropertyList({ waiting = false }: { waiting?: boolean }) {
  const { properties: words, roles, join } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const reference = useReference();
  const names = usePropertyNames();
  const typeName = useTypeName();
  const areaName = useAreaName();
  const [params, change] = useAddress();
  const [hiddenColumns, hideColumns] = usePreference('property-columns');
  const hidden = (hiddenColumns ?? '').split(',').filter(Boolean);
  const allowed = HOLDS_PROPERTIES.some((p) => p in permissions);

  const types = reference?.propertyTypes ?? [];
  const areas = reference?.areas ?? [];
  const list = readList(params, {
    sorts: PROPERTY_SORTS,
    filters: {
      type: types.map((t) => t.code),
      area: areas.map((a) => a.code),
      state: PROPERTY_STATES,
    },
  });
  // Newest first, until the person asks for something else.
  const sort = params.has('sort') ? list.sort : { key: 'added', descending: true };
  const search = useSettled(list.search.trim());
  const query = new URLSearchParams({
    sort: sort.key,
    order: sort.descending ? 'desc' : 'asc',
    page: String(list.page),
    size: String(PAGE_SIZE),
    ...(waiting && { waiting: '1' }),
    ...(search && { q: search }),
  });
  for (const [name, values] of Object.entries(list.filters))
    if (values.length > 0) query.set(name, values.join());
  const address = query.toString();
  const { data, error, refetch } = useQuery({
    queryKey: ['properties', address],
    queryFn: () => api('GET', `/properties?${address}`, propertyPage),
    // The names of types and areas in the address are checked against the reference list first.
    enabled: allowed && reference !== undefined,
    placeholderData: keepPreviousData,
  });
  const filtered = search !== '' || Object.values(list.filters).some((f) => f.length > 0);
  const clear = () => change({ q: null, type: null, area: null, state: null });

  if (!allowed) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={roles.executive} />
        </Panel>
      </PageBody>
    );
  }

  const columns: Column<PropertyRow>[] = [
    {
      key: 'name',
      header: words.property,
      sortable: true,
      cell: (p) => (
        <>
          <span className="block font-medium">{p.name}</span>
          <Ltr className="text-caption whitespace-nowrap text-muted">{p.refNo}</Ltr>
        </>
      ),
    },
    { key: 'type', header: words.type, cell: (p) => names.type(p.type) },
    { key: 'area', header: words.area, cell: (p) => names.area(p) },
    {
      key: 'size',
      header: words.size,
      sortable: true,
      cell: (p) => (
        <span className="tabular whitespace-nowrap">{words.metres(showNumber(p.size))}</span>
      ),
    },
    { key: 'offers', header: words.offers, cell: (p) => <Offers offers={p.offers} /> },
    {
      key: 'state',
      header: words.state,
      sortable: true,
      phone: 'side',
      cell: (p) => <StatusTag tone={STATE_TONES[p.state]}>{words.states[p.state]}</StatusTag>,
    },
    {
      key: 'by',
      header: words.addedBy,
      phone: 'hidden',
      cell: (p) => p.addedBy ?? words.thePortal,
    },
  ];
  const shown = columns.filter((c, i) => i === 0 || !hidden.includes(c.key));
  const onSort = (next: typeof sort) => change({ sort: sortParam(next) });
  const chip = (
    name: 'type' | 'area' | 'state',
    label: string,
    options: { value: string; label: string }[],
  ) => (
    <FilterChip
      label={label}
      options={options}
      value={list.filters[name] ?? []}
      onChange={(value) => change({ [name]: value })}
    />
  );

  return (
    <PageBody wide>
      <PageHeader
        title={waiting ? words.reviewsTitle : words.title}
        description={waiting ? words.reviewsAbout : words.about}
        actions={
          !waiting &&
          'property.create' in permissions && (
            <Button asChild variant="primary">
              <Link href="/collect">
                <MapPinPlus aria-hidden />
                {words.add}
              </Link>
            </Button>
          )
        }
      />
      <Toolbar
        end={
          <>
            <SortMenu columns={shown} sort={sort} onSort={onSort} />
            <ColumnsMenu
              columns={columns}
              hidden={hidden}
              onChange={(next) => hideColumns(next.join())}
            />
          </>
        }
      >
        <SearchField label={words.search} value={list.search} onChange={(q) => change({ q })} />
        {chip(
          'type',
          words.type,
          types.map((t) => ({ value: t.code, label: typeName(t) })),
        )}
        {chip(
          'area',
          words.area,
          areas.map((a) => ({ value: a.code, label: areaName(a) })),
        )}
        {!waiting &&
          chip(
            'state',
            words.state,
            PROPERTY_STATES.map((value) => ({ value, label: words.states[value] })),
          )}
        {filtered && <ClearFilters onClear={clear} />}
      </Toolbar>
      <Panel flush>
        {error instanceof ApiFailure && !data ? (
          <ErrorState
            message={failureText(error)}
            requestId={error.requestId}
            onRetry={() => void refetch()}
          />
        ) : (
          <DataTable
            caption={waiting ? words.reviewsTitle : words.list}
            columns={shown}
            rows={data?.properties}
            rowKey={(p) => p.id}
            sort={sort}
            onSort={onSort}
            open={{ verb: words.open, href: (p) => `/properties/${p.id}`, as: Link }}
            paging={{
              page: list.page,
              pageSize: PAGE_SIZE,
              total: data?.total ?? 0,
              onPage: (page) => change({ page: page > 1 ? String(page) : null }),
            }}
            empty={
              filtered || list.page > 1 ? (
                <EmptyState
                  title={words.noMatch}
                  action={
                    <ClearFilters
                      onClear={() =>
                        change({ page: null, q: null, type: null, area: null, state: null })
                      }
                    />
                  }
                >
                  {words.noMatchHint}
                </EmptyState>
              ) : waiting ? (
                <EmptyState title={words.reviewsNone}>{words.reviewsNoneHint}</EmptyState>
              ) : (
                <EmptyState title={words.none}>{words.noneHint}</EmptyState>
              )
            }
          />
        )}
      </Panel>
    </PageBody>
  );

  function Offers({ offers }: { offers: PropertyRow['offers'] }) {
    const [first, ...others] = offers;
    if (!first) return <span className="text-muted">{words.noOffer}</span>;
    return (
      <>
        <span className="text-muted">{words.operations[first.operation]}</span>{' '}
        {first.price ? (
          <Money piastres={first.price} className="font-medium" />
        ) : (
          <span className="text-muted">{words.noPrice}</span>
        )}
        {others.length > 0 && (
          <span className="text-caption text-muted">
            {join}
            {words.more(others.length)}
          </span>
        )}
      </>
    );
  }
}
