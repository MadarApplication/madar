'use client';
import { type Notification, notificationPage, unreadCount } from '@madar/contracts';
import {
  Button,
  cn,
  DateText,
  EmptyState,
  ErrorState,
  IconButton,
  Loading,
  PageBody,
  PageHeader,
  Panel,
  Skeleton,
} from '@madar/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import Link from 'next/link';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { Failure } from './form-parts';

const EVERY_MINUTE = 60_000;

/** In the top strip of every page. The number is also in its name, for whoever cannot see it. */
export function NotificationBell() {
  const { notifications: words } = useWords();
  const { data } = useQuery({
    queryKey: ['notifications', 'count'],
    queryFn: () => api('GET', '/notifications?limit=1', notificationPage),
    refetchInterval: EVERY_MINUTE,
  });
  const unread = data?.unread ?? 0;
  return (
    <IconButton
      asChild
      label={`${words.title}: ${words.unread(unread)}`}
      className="relative max-md:text-on-frame"
    >
      <Link href="/notifications">
        <Bell aria-hidden />
        {unread > 0 && (
          <span
            aria-hidden
            className="tabular absolute -end-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[0.625rem] leading-4 font-semibold text-on-danger"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Link>
    </IconButton>
  );
}

export function NotificationsPage() {
  const { notifications: words } = useWords();
  const failureText = useFailureText();
  const client = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: ['notifications', 'list'],
    queryFn: ({ pageParam }) =>
      api(
        'GET',
        `/notifications?limit=30${pageParam === null ? '' : `&before=${pageParam}`}`,
        notificationPage,
      ),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextBefore,
  });
  const entries = list.data?.pages.flatMap((page) => page.entries);
  const unread = list.data?.pages[0]?.unread ?? 0;
  const newest = entries?.[0];
  const readAll = useMutation({
    // Up to the newest one on the page: what arrives in between stays unread.
    mutationFn: (upTo: number) => api('POST', '/notifications/read', unreadCount, { upTo }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['notifications'] }),
  });
  return (
    <PageBody>
      <PageHeader
        title={words.title}
        description={words.about}
        actions={
          newest &&
          unread > 0 && (
            <Button loading={readAll.isPending} onClick={() => readAll.mutate(newest.id)}>
              <CheckCheck aria-hidden />
              {words.readAll}
            </Button>
          )
        }
      />
      <div className="flex max-w-3xl flex-col gap-4">
        <Failure error={readAll.error} />
        <Panel flush>
          {list.error instanceof ApiFailure && !entries ? (
            <ErrorState
              message={failureText(list.error)}
              requestId={list.error.requestId}
              onRetry={() => void list.refetch()}
            />
          ) : !entries ? (
            <Loading className="flex flex-col gap-3 p-4.5">
              <Skeleton className="h-11" />
              <Skeleton className="h-11" />
            </Loading>
          ) : entries.length === 0 ? (
            <EmptyState title={words.none}>{words.noneHint}</EmptyState>
          ) : (
            <ul aria-label={words.list} className="divide-y divide-line">
              {entries.map((n) => (
                <Entry key={n.id} entry={n} />
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Older loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          )}
        </Panel>
      </div>
    </PageBody>
  );
}

const Older = ({ loading, onMore }: { loading: boolean; onMore: () => void }) => {
  const { audit } = useWords();
  return (
    <div className="border-t border-line p-3">
      <Button size="sm" loading={loading} onClick={onMore}>
        {audit.older}
      </Button>
    </div>
  );
};

function Entry({ entry: n }: { entry: Notification }) {
  const { notifications: words, audit, join } = useWords();
  const { verdict, who } = n.detail;
  const finding = typeof verdict === 'string' && audit.verdicts[verdict];
  const property = n.recordType === 'property' ? (n.recordName ?? words.aProperty) : null;
  // An alert about a colleague names them: management has to know whom to ask.
  const about = property ?? (typeof who === 'string' ? who : null);
  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          'mt-2 size-2 shrink-0 rounded-full',
          n.read ? 'border border-line-strong' : 'bg-accent',
        )}
      />
      <span className="min-w-0 flex-1">
        <span className={cn('block', !n.read && 'font-medium')}>
          {words.kinds[n.kind] ?? n.kind}
          {!n.read && <span className="sr-only"> ({words.isNew})</span>}
        </span>
        {(about || finding) && (
          <span className="block text-caption text-muted">
            {[about, finding].filter(Boolean).join(join)}
          </span>
        )}
      </span>
      <span className="shrink-0 text-caption text-muted">
        <DateText value={n.at} as="short" />
      </span>
    </>
  );
  const row = 'flex items-start gap-3 px-4.5 py-3';
  const href =
    n.recordType === 'lead' && n.recordId
      ? `/inbox/${n.recordId}`
      : n.recordType === 'privacy' && n.recordId
        ? `/data-requests/${n.recordId}`
        : n.recordType === 'verification' && n.recordId
          ? `/verifications/${n.recordId}`
          : n.recordType === 'referral'
            ? '/inbox'
            : n.recordType === 'property' && n.recordName
              ? `/properties/${n.recordId}`
              : null;
  return (
    <li>
      {href ? (
        <Link
          href={href}
          className={cn(row, 'transition-colors hover:bg-canvas focus-visible:-outline-offset-2')}
        >
          {body}
        </Link>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  );
}
