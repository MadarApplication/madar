'use client';
import { type DealRow, dealPage, DEALS_PAGE_SIZE } from '@madar/contracts';
import {
  type Column,
  DataTable,
  EmptyState,
  ErrorState,
  Ltr,
  Money,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  Segmented,
  Toolbar,
} from '@madar/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useAddress } from '../lib/list-address';
import { DealStageTag } from './deal-stage';
import { useMe } from './staff-shell';

export function DealList() {
  const { deals: words, properties, roles } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const [params, change] = useAddress();
  const state = params.get('state') === 'ended' ? 'ended' : 'open';
  const mine = params.get('mine') === '1' ? '1' : '0';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const allowed = 'deal.read' in permissions;
  const address = `state=${state}&mine=${mine}&page=${page}`;
  const { data, error, refetch } = useQuery({
    queryKey: ['deals', address],
    queryFn: () => api('GET', `/deals?${address}`, dealPage),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });

  if (!allowed) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={roles.executive} />
        </Panel>
      </PageBody>
    );
  }

  const columns: Column<DealRow>[] = [
    {
      key: 'deal',
      header: words.client,
      cell: (d) => (
        <>
          <span className="block font-medium">{d.client}</span>
          <span className="text-caption text-muted">
            <Ltr>{d.refNo}</Ltr>
          </span>
        </>
      ),
    },
    {
      key: 'property',
      header: words.property,
      cell: (d) => (
        <>
          <span className="block">
            {properties.operations[d.operation]} · {d.areaName}
          </span>
          <span className="text-caption text-muted">
            <Ltr>{d.propertyRef}</Ltr> · {d.whole ? words.wholeProperty : d.scopeName}
          </span>
        </>
      ),
    },
    {
      key: 'value',
      header: words.value,
      phone: 'hidden',
      cell: (d) =>
        d.value && (
          <span className="whitespace-nowrap">
            <Money piastres={d.value} />
            {d.operation === 'rent' && ` ${words.perMonth}`}
          </span>
        ),
    },
    {
      key: 'stage',
      header: words.stage,
      phone: 'side',
      cell: (d) => <DealStageTag stage={d.stage} />,
    },
    { key: 'owner', header: words.owner, cell: (d) => d.owner },
  ];

  return (
    <PageBody wide>
      <PageHeader title={words.title} description={words.intro} />
      <Toolbar>
        <Segmented
          label={words.stateLabel}
          value={state}
          options={[
            { value: 'open', label: words.open },
            { value: 'ended', label: words.ended },
          ]}
          onChange={(next) => change({ state: next === 'open' ? null : next, page: null })}
        />
        <Segmented
          label={words.whose}
          value={mine}
          options={[
            { value: '0', label: words.everyone },
            { value: '1', label: words.mine },
          ]}
          onChange={(next) => change({ mine: next === '1' ? '1' : null, page: null })}
        />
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
            caption={words.title}
            columns={columns}
            rows={data?.deals}
            rowKey={(d) => d.id}
            open={{ verb: words.openOne, href: (d) => `/deals/${d.id}`, as: Link }}
            paging={{
              page,
              pageSize: DEALS_PAGE_SIZE,
              total: data?.total ?? 0,
              onPage: (next) => change({ page: next > 1 ? String(next) : null }),
            }}
            empty={<EmptyState title={words.none}>{words.noneHint}</EmptyState>}
          />
        )}
      </Panel>
    </PageBody>
  );
}
