'use client';
import { leadPage, LEADS_PAGE_SIZE, type LeadRow } from '@madar/contracts';
import {
  Button,
  type Column,
  DataTable,
  DateText,
  EmptyState,
  ErrorState,
  Ltr,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  Segmented,
  StatusTag,
  Toolbar,
} from '@madar/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useAddress } from '../lib/list-address';
import { NewLead } from './new-lead';
import { ProspectPanel } from './prospect-list';
import { useMe } from './staff-shell';
import { localPhone } from './staff-view';

/** Every request from every source that this person may see (specification §1.3). */
export function LeadList() {
  const { inbox: words, roles } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const [params, change] = useAddress();
  const [adding, setAdding] = useState(false);
  const state = params.get('state') === 'closed' ? 'closed' : 'open';
  const mine = params.get('mine') === '1' ? '1' : '0';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const allowed = 'lead.read' in permissions;
  const address = `state=${state}&mine=${mine}&page=${page}`;
  const { data, error, refetch } = useQuery({
    queryKey: ['leads', address],
    queryFn: () => api('GET', `/leads?${address}`, leadPage),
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

  const columns: Column<LeadRow>[] = [
    {
      key: 'name',
      header: words.client,
      cell: (l) => (
        <>
          <span className="block font-medium">{l.name}</span>
          <Ltr className="text-caption whitespace-nowrap text-muted">{l.refNo}</Ltr>
        </>
      ),
    },
    {
      key: 'phone',
      header: words.phone,
      phone: 'hidden',
      cell: (l) => l.phone && <Ltr className="whitespace-nowrap">{localPhone(l.phone)}</Ltr>,
    },
    {
      key: 'about',
      header: words.about,
      cell: (l) => (
        <>
          <span className="block">{words.kinds[l.kind]}</span>
          <span className="text-caption text-muted">{l.areaName ?? words.anyArea}</span>
        </>
      ),
    },
    { key: 'source', header: words.source, phone: 'hidden', cell: (l) => words.sources[l.source] },
    {
      key: 'stage',
      header: words.stage,
      phone: 'side',
      cell: (l) => (
        <span className="flex flex-wrap gap-1">
          <StatusTag tone={l.stage === 'closed' ? 'neutral' : 'success'}>
            {words.stages[l.stage]}
          </StatusTag>
          {l.ack === 'pending' && <StatusTag tone="warning">{words.ackPending}</StatusTag>}
        </span>
      ),
    },
    { key: 'who', header: words.assignee, cell: (l) => l.assignee ?? words.nobody },
    {
      key: 'next',
      header: words.followUp,
      phone: 'hidden',
      cell: (l) =>
        l.nextFollowUp && (
          <span className="whitespace-nowrap">
            <DateText value={l.nextFollowUp} as="short" />
          </span>
        ),
    },
  ];

  return (
    <PageBody wide>
      <PageHeader
        title={words.title}
        description={words.intro}
        actions={
          'lead.write' in permissions && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              {words.add}
            </Button>
          )
        }
      />
      <Toolbar>
        <Segmented
          label={words.stateLabel}
          value={state}
          options={[
            { value: 'open', label: words.open },
            { value: 'closed', label: words.closed },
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
            rows={data?.leads}
            rowKey={(l) => l.id}
            open={{ verb: words.openOne, href: (l) => `/inbox/${l.id}`, as: Link }}
            paging={{
              page,
              pageSize: LEADS_PAGE_SIZE,
              total: data?.total ?? 0,
              onPage: (next) => change({ page: next > 1 ? String(next) : null }),
            }}
            empty={<EmptyState title={words.none}>{words.noneHint}</EmptyState>}
          />
        )}
      </Panel>
      <ProspectPanel kind="referral" />
      <NewLead open={adding} onClose={() => setAdding(false)} />
    </PageBody>
  );
}
