'use client';
import { verificationPage, type VerificationPage } from '@madar/contracts';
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
  Segmented,
  StatusTag,
  Toolbar,
} from '@madar/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useAddress } from '../lib/list-address';
import { useMe } from './staff-shell';

type Row = VerificationPage['requests'][number];
export const VERIFICATION_TONES = {
  pending: 'warning',
  verified: 'success',
  rejected: 'danger',
  expired: 'neutral',
} as const;

/** BR-04. Each request is opened to see its papers and decide. */
export function VerificationList() {
  const { verifications: words, roles } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const [params, change] = useAddress();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const state = params.get('state') === 'decided' ? 'decided' : 'open';
  const allowed = 'role.verify' in permissions;
  const { data, error, refetch } = useQuery({
    queryKey: ['verifications', state, page],
    queryFn: () => api('GET', `/role-verifications?state=${state}&page=${page}`, verificationPage),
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
      key: 'name',
      header: words.name,
      phone: 'lead',
      cell: (r) => <span className="font-medium">{r.name}</span>,
    },
    { key: 'subject', header: words.subject, cell: (r) => words.subjects[r.subject] },
    { key: 'ref', header: words.ref, cell: (r) => <Ltr>{r.refNo}</Ltr> },
    {
      key: 'state',
      header: words.state,
      phone: 'side',
      cell: (r) => (
        <StatusTag tone={VERIFICATION_TONES[r.state]}>{words.states[r.state]}</StatusTag>
      ),
    },
    {
      key: 'at',
      header: words.requestedAt,
      cell: (r) => <DateText value={r.requestedAt} as="date" />,
    },
  ];
  return (
    <PageBody wide>
      <PageHeader title={words.title} description={words.intro} />
      <Toolbar>
        <Segmented
          label={words.state}
          value={state}
          options={(['open', 'decided'] as const).map((value) => ({
            value,
            label: words.tabs[value],
          }))}
          onChange={(next) => change({ state: next === 'open' ? null : next, page: null })}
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
            rows={data?.requests}
            rowKey={(r) => r.id}
            open={{ verb: words.open, href: (r) => `/verifications/${r.id}`, as: Link }}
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
