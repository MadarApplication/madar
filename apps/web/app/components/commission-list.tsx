'use client';
import { COMMISSION_TABS, commissionPage, type CommissionTab } from '@madar/contracts';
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
  StatusTag,
  Toolbar,
} from '@madar/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { z } from 'zod';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useAddress } from '../lib/list-address';
import { LINE_TONES } from './deal-commission';
import { useMe } from './staff-shell';

type Row = z.infer<typeof commissionPage>['lines'][number];

/** The lines that wait for someone. Each one is worked on its deal's page. */
export function CommissionList() {
  const { commission: words, deals, roles } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const [params, change] = useAddress();
  const asked = params.get('tab') as CommissionTab;
  const tab = COMMISSION_TABS.includes(asked) ? asked : 'approval';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const allowed = 'commission.read' in permissions;
  const address = `tab=${tab}&page=${page}`;
  const { data, error, refetch } = useQuery({
    queryKey: ['commissions', address],
    queryFn: () => api('GET', `/commission-lines?${address}`, commissionPage),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });

  if (!allowed) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={roles.finance} />
        </Panel>
      </PageBody>
    );
  }

  const columns: Column<Row>[] = [
    {
      key: 'line',
      header: words.line,
      cell: (l) => (
        <>
          <span className="block font-medium">{deals.capacities[l.capacity]}</span>
          <span className="text-caption text-muted">
            <Ltr>{l.refNo}</Ltr> · <Ltr>{l.dealRef}</Ltr>
          </span>
        </>
      ),
    },
    {
      key: 'gross',
      header: words.gross,
      cell: (l) => (l.gross ? <Money piastres={l.gross} /> : words.vatUnknown),
    },
    {
      key: 'collected',
      header: words.collected,
      phone: 'hidden',
      cell: (l) => <Money piastres={l.collected} />,
    },
    {
      key: 'state',
      header: words.state,
      phone: 'side',
      cell: (l) => (
        <StatusTag tone={l.needsSettlement ? 'warning' : LINE_TONES[l.state]}>
          {l.needsSettlement
            ? words.tabs.settlement
            : l.moneyBack
              ? words.tabs.money_back
              : words.states[l.state]}
        </StatusTag>
      ),
    },
  ];

  return (
    <PageBody wide>
      <PageHeader title={words.listTitle} description={words.listIntro} />
      <Toolbar>
        <Segmented
          label={words.tabLabel}
          value={tab}
          options={COMMISSION_TABS.map((value) => ({ value, label: words.tabs[value] }))}
          onChange={(next) => change({ tab: next === 'approval' ? null : next, page: null })}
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
            caption={words.listTitle}
            columns={columns}
            rows={data?.lines}
            rowKey={(l) => l.id}
            open={{ verb: deals.openOne, href: (l) => `/deals/${l.dealId}`, as: Link }}
            paging={{
              page,
              pageSize: 25,
              total: data?.total ?? 0,
              onPage: (next) => change({ page: next > 1 ? String(next) : null }),
            }}
            empty={<EmptyState title={words.listEmpty}>{words.listEmptyHint}</EmptyState>}
          />
        )}
      </Panel>
    </PageBody>
  );
}
