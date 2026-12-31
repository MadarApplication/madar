'use client';
import { protectionPage, type ProtectionPage } from '@madar/contracts';
import {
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
  StatusTag,
} from '@madar/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useAddress } from '../lib/list-address';
import { useMe } from './staff-shell';

type Row = ProtectionPage['protections'][number];
const TONES = {
  provisional: 'warning',
  active: 'success',
  lapsed: 'neutral',
  expired: 'neutral',
  removed: 'neutral',
} as const;

/** BR-13, BR-51. The decision itself is taken on the request, with everything about it in view. */
export function ProtectionList() {
  const { protections: words, roles } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const [params, change] = useAddress();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const allowed = 'lead.read' in permissions;
  const { data, error, refetch } = useQuery({
    queryKey: ['protections', page],
    queryFn: () => api('GET', `/protections?page=${page}`, protectionPage),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });
  if (!allowed) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={roles.coordinator} />
        </Panel>
      </PageBody>
    );
  }
  const columns: Column<Row>[] = [
    {
      key: 'client',
      header: words.client,
      phone: 'lead',
      cell: (p) => <span className="font-medium">{p.name}</span>,
    },
    { key: 'property', header: words.property, cell: (p) => <Ltr>{p.propertyRef}</Ltr> },
    {
      key: 'state',
      header: words.state,
      phone: 'side',
      cell: (p) => <StatusTag tone={TONES[p.state]}>{words.states[p.state]}</StatusTag>,
    },
    {
      key: 'until',
      header: words.until,
      cell: (p) => (
        <DateText value={p.state === 'provisional' ? p.provisionalUntil : p.endsAt} as="date" />
      ),
    },
    {
      key: 'claim',
      header: words.claim,
      hideOnPhone: (p) => !p.claim,
      cell: (p) =>
        p.claim ? (
          <>
            <StatusTag tone={p.claim.state === 'pending' ? 'warning' : 'neutral'}>
              {words.claims[p.claim.state]}
            </StatusTag>
            <span className="block text-caption text-muted" dir="auto">
              {p.claim.statement}
            </span>
          </>
        ) : (
          '—'
        ),
    },
  ];
  return (
    <PageBody wide>
      <PageHeader title={words.title} description={words.intro} />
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
            rows={data?.protections}
            rowKey={(p) => p.id}
            open={{ verb: words.open, href: (p) => `/inbox/${p.leadId}`, as: Link }}
            paging={{
              page,
              pageSize: 25,
              total: data?.total ?? 0,
              onPage: (next) => change({ page: next > 1 ? String(next) : null }),
            }}
            empty={<EmptyState title={words.none} />}
          />
        )}
      </Panel>
    </PageBody>
  );
}
