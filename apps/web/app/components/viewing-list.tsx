'use client';
import { type Viewing, viewingsWeek } from '@madar/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  Loading,
  Ltr,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  Skeleton,
  StatusTag,
  formatDate,
  useLang,
  WeekStrip,
} from '@madar/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useAddress } from '../lib/list-address';
import { useMe } from './staff-shell';
import { addDays, cairoDayOf, cairoTimeOf } from './viewing-text';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What waits comes first, then the week (specification §1.3). */
export function ViewingList() {
  const { viewings: words, roles } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const [params, change] = useAddress();
  const today = cairoDayOf(new Date());
  const asked = params.get('from') ?? '';
  const from = DAY.test(asked) ? asked : today;
  const allowed = 'viewing.schedule' in permissions || 'attendance.record' in permissions;
  const { data, error, refetch } = useQuery({
    queryKey: ['viewings', from],
    queryFn: () => api('GET', `/viewings?from=${from}&days=7`, viewingsWeek),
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
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const of = (date: string) =>
    (data?.viewings ?? []).filter((v) => cairoDayOf(v.startsAt) === date);
  const chosenDay = params.get('day') ?? '';
  const chosen = days.includes(chosenDay)
    ? chosenDay
    : (days.find((d) => of(d).length) ?? days[0]!);

  return (
    <PageBody>
      <PageHeader title={words.title} description={words.intro} />
      {error instanceof ApiFailure && !data ? (
        <Panel>
          <ErrorState
            message={failureText(error)}
            requestId={error.requestId}
            onRetry={() => void refetch()}
          />
        </Panel>
      ) : !data ? (
        <Loading>
          <Skeleton className="h-48" />
        </Loading>
      ) : (
        <div className="flex flex-col gap-4">
          {data.waiting.length > 0 && (
            <Panel title={words.waiting} flush>
              <Rows label={words.waiting} list={data.waiting} waiting />
            </Panel>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => change({ from: addDays(from, -7), day: null })}>
              {words.previous}
            </Button>
            <Button size="sm" onClick={() => change({ from: null, day: null })}>
              {words.thisWeek}
            </Button>
            <Button size="sm" onClick={() => change({ from: addDays(from, 7), day: null })}>
              {words.next}
            </Button>
          </div>
          <WeekStrip
            label={words.week}
            value={days.indexOf(chosen)}
            onChange={(i) => change({ day: days[i]! })}
            days={days.map((date) => ({
              date: `${date}T12:00:00Z`,
              count: of(date).length,
              countText: words.count(of(date).length),
              today: date === data.today,
              alert: of(date).some((v) => v.state === 'scheduled' && v.ack !== 'completed')
                ? words.ackPending
                : undefined,
            }))}
          />
          <Panel flush>
            {of(chosen).length === 0 ? (
              <EmptyState title={words.none}>{words.noneHint}</EmptyState>
            ) : (
              <Rows label={words.day} list={of(chosen)} />
            )}
          </Panel>
        </div>
      )}
    </PageBody>
  );
}

function Rows({ label, list, waiting }: { label: string; list: Viewing[]; waiting?: boolean }) {
  const { viewings: words, join } = useWords();
  const lang = useLang();
  return (
    <ul aria-label={label} className="divide-y divide-line">
      {list.map((v) => (
        <li key={v.id}>
          <Link
            href={`/inbox/${v.leadId}`}
            className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4.5 py-3 transition-colors hover:bg-canvas focus-visible:-outline-offset-2"
          >
            <span className="tabular font-semibold">
              {waiting ? (
                formatDate(v.startsAt, lang, 'time')
              ) : (
                <Ltr>{cairoTimeOf(v.startsAt)}</Ltr>
              )}
            </span>
            <span className="min-w-0 flex-1 basis-48">
              <span className="block font-medium">{v.name}</span>
              <span className="block text-caption text-muted">
                {[v.property, v.meetingPoint, v.assignee ?? words.nobody].join(join)}
              </span>
            </span>
            <span className="flex flex-wrap gap-1">
              {v.state !== 'scheduled' && (
                <StatusTag tone={v.state === 'attended' ? 'success' : 'neutral'}>
                  {words.states[v.state]}
                </StatusTag>
              )}
              {v.state === 'scheduled' && v.ack !== 'completed' && (
                <StatusTag tone="warning">{words.ackPending}</StatusTag>
              )}
              {v.state === 'scheduled' && v.due && v.ack === 'completed' && (
                <StatusTag tone="warning">{words.noAttendance}</StatusTag>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
