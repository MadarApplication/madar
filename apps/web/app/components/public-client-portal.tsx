'use client';
import {
  type ClientRequest,
  clientPortal,
  type ClientViewing,
  ERRORS,
  viewingChanged,
} from '@madar/contracts';
import {
  Button,
  formatDate,
  KeyValues,
  Loading,
  Money,
  Notice,
  Panel,
  Skeleton,
  StatusTag,
  type Tone,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiFailure } from '../lib/api';
import { LoginFlow } from './login-flow';
import { showNumber } from './public-listing-text';

/** The public site is in Arabic only (D-31). */
const STATUS: Record<ClientRequest['status'], { tone: Tone; label: string }> = {
  review: { tone: 'warning', label: 'مدار بتراجع طلبك' },
  ready: { tone: 'info', label: 'جاهز لتحديد معاينة' },
  viewing: { tone: 'success', label: 'فيه معاينة متحددة' },
  progress: { tone: 'info', label: 'شغالين عليه' },
  closed: { tone: 'neutral', label: 'اتقفل' },
};
const VIEWING_STATES: Record<ClientViewing['state'], { tone: Tone; label: string }> = {
  scheduled: { tone: 'success', label: 'متحددة' },
  attended: { tone: 'info', label: 'تمت' },
  cancelled: { tone: 'neutral', label: 'اتلغت' },
};
const SOURCES = { website: 'الموقع', phone: 'تليفون', whatsapp: 'واتساب', walk_in: 'زيارة' };
const OPERATIONS = { rent: 'إيجار', sale: 'شراء' };
const SEGMENTS = { industrial: 'صناعي', commercial: 'تجاري' };

const message = (error: Error) =>
  error instanceof ApiFailure && error.code !== 'OFFLINE'
    ? ERRORS[error.code].message
    : 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني';

export function ClientPortal({ page }: { page: 'requests' | 'viewings' }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['client-portal'],
    queryFn: () => api('GET', '/client/portal', clientPortal),
  });
  const code = error instanceof ApiFailure ? error.code : null;
  if (code === 'UNAUTHENTICATED' || code === 'SESSION_EXPIRED' || code === 'FORBIDDEN') {
    return (
      <LoginFlow site="public" afterLogin={page === 'viewings' ? '/client/viewings' : '/client'} />
    );
  }
  if (error) {
    return (
      <Notice tone="danger" title={message(error)}>
        <Button size="sm" onClick={() => void refetch()}>
          جرّب تاني
        </Button>
      </Notice>
    );
  }
  if (!data) {
    return (
      <Loading>
        <Skeleton className="h-40" />
      </Loading>
    );
  }
  if (page === 'viewings') {
    return data.viewings.length === 0 ? (
      <p className="text-muted">لسه مفيش معاينات.</p>
    ) : (
      <div className="flex flex-col gap-4">
        {data.viewings.map((v) => (
          <Viewing key={v.id} viewing={v} />
        ))}
        <p className="text-caption text-muted">
          تواصلك كله مع فريق مدار، من غير اسم المالك ولا رقمه.
        </p>
      </div>
    );
  }
  return data.requests.length === 0 ? (
    <p className="text-muted">
      لسه مفيش طلبات بالرقم ده.{' '}
      <a href="/request" className="font-semibold text-accent-text underline">
        سيب طلبك
      </a>
    </p>
  ) : (
    <div className="flex flex-col gap-4">
      {data.requests.map((r) => (
        <RequestPanel key={r.id} request={r} />
      ))}
    </div>
  );
}

function useCommand() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api('POST', path, viewingChanged, body),
    // A refusal means the page is out of date, so it is read again either way.
    onSettled: () => client.invalidateQueries({ queryKey: ['client-portal'] }),
  });
}

const PENDING = (
  <Notice tone="warning" title="الإقرار معلّق">
    <p>رد «موافق» على رسالة الواتساب، أو منسق مدار هيكمّله معاك قبل المعاينة.</p>
  </Notice>
);

function RequestPanel({ request: r }: { request: ClientRequest }) {
  const command = useCommand();
  const q = r.request;
  const size =
    q && (q.minAreaM2 ?? q.maxAreaM2) !== null
      ? [q.minAreaM2, q.maxAreaM2].map((v) => (v === null ? '—' : showNumber(v))).join(' – ') +
        ' م²'
      : null;
  const items = q
    ? [
        { label: 'العملية', value: OPERATIONS[q.operation] },
        { label: 'النوع', value: [SEGMENTS[q.segment], ...q.types].join('، ') },
        ...(q.areas.length ? [{ label: 'المناطق', value: q.areas.join('، ') }] : []),
        ...(size ? [{ label: 'المساحة', value: size }] : []),
        ...(q.budgetPiastres !== null
          ? [{ label: 'الميزانية', value: <Money piastres={String(q.budgetPiastres)} /> }]
          : []),
        ...(q.activity ? [{ label: 'النشاط', value: q.activity }] : []),
        ...(q.start ? [{ label: 'البداية', value: q.start }] : []),
      ]
    : [];
  return (
    <Panel title={r.property ?? 'طلب عام'}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusTag tone={STATUS[r.status].tone}>{STATUS[r.status].label}</StatusTag>
          <span className="text-caption text-muted">
            <bdi dir="ltr">{r.refNo}</bdi> · {formatDate(r.createdAt, 'ar')}
          </span>
          {r.slug && (
            <a
              href={`/listings/${r.slug}`}
              className="text-caption font-semibold text-accent-text underline"
            >
              صفحة العرض
            </a>
          )}
        </div>
        {items.length > 0 && <KeyValues items={items} />}
        {r.ackPending && PENDING}
        {r.proposal && <Choose proposal={r.proposal} command={command} />}
        {r.canAskTime && (
          <div>
            <Button
              size="sm"
              loading={command.isPending}
              onClick={() => command.mutate({ path: `/client/requests/${r.id}/ask-time` })}
            >
              اطلب موعد معاينة
            </Button>
          </div>
        )}
        {r.askedTime && <p className="text-caption text-muted">طلبك موعد وصل لفريق مدار.</p>}
        {command.error && <Notice tone="danger" title={message(command.error)} />}
        {r.ownerSees && (
          <p className="border-t border-line pt-3 text-caption text-muted">
            <span className="font-semibold">ما يراه المالك: </span>
            {r.ownerSees.clientType === 'company' ? 'شركة' : 'فرد'}، «{r.ownerSees.activity}»، عن
            طريق {SOURCES[r.ownerSees.source]}.{' '}
            {r.identityRevealedAt ? 'ميزانيتك مش ظاهرة له.' : 'من غير اسمك ولا رقمك ولا ميزانيتك.'}
          </p>
        )}
        {r.identityRevealedAt && (
          <p className="text-caption text-muted">
            اسمك ورقمك اتكشفوا للمالك يوم {formatDate(r.identityRevealedAt, 'ar')} بسبب مطالبة.
          </p>
        )}
      </div>
    </Panel>
  );
}

function Choose({
  proposal,
  command,
}: {
  proposal: NonNullable<ClientRequest['proposal']>;
  command: ReturnType<typeof useCommand>;
}) {
  return (
    <div role="group" aria-label="اختار موعد المعاينة" className="flex flex-col gap-2">
      <p className="font-semibold">اختار موعد المعاينة</p>
      <p className="text-caption text-muted">نقطة اللقاء: {proposal.meetingPoint}</p>
      <div className="flex flex-wrap gap-2">
        {proposal.times.map((startsAt) => (
          <Button
            key={startsAt}
            disabled={command.isPending}
            onClick={() =>
              command.mutate({
                path: `/client/proposals/${proposal.id}/choose`,
                body: { startsAt },
              })
            }
          >
            {formatDate(startsAt, 'ar', 'time')}
          </Button>
        ))}
      </div>
    </div>
  );
}

function Viewing({ viewing: v }: { viewing: ClientViewing }) {
  const command = useCommand();
  // Holds the version being cancelled, so that a changed viewing asks again.
  const [confirming, setConfirming] = useState(0);
  return (
    <Panel title={v.property}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusTag tone={VIEWING_STATES[v.state].tone}>{VIEWING_STATES[v.state].label}</StatusTag>
          <span className="text-caption text-muted">
            <bdi dir="ltr">{v.refNo}</bdi>
          </span>
        </div>
        <KeyValues
          items={[
            { label: 'الموعد', value: formatDate(v.startsAt, 'ar', 'time') },
            { label: 'نقطة اللقاء', value: v.meetingPoint },
            ...(v.code
              ? [
                  {
                    label: 'رمز الحضور',
                    value: (
                      <bdi dir="ltr" className="tabular text-title font-semibold tracking-widest">
                        {v.code}
                      </bdi>
                    ),
                  },
                ]
              : []),
          ]}
        />
        {v.code && (
          <p className="text-caption text-muted">
            اديه لمنسق مدار في الموقع بس. ماتبعتوش لحد قبلها.
          </p>
        )}
        {v.ackPending && PENDING}
        {v.canCancel &&
          (confirming === v.version ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>تلغي المعاينة دي؟</span>
              <Button
                size="sm"
                variant="danger"
                loading={command.isPending}
                onClick={() =>
                  command.mutate({
                    path: `/client/viewings/${v.id}/cancel`,
                    body: { version: v.version },
                  })
                }
              >
                أيوه، الغيها
              </Button>
              <Button size="sm" onClick={() => setConfirming(0)}>
                لا
              </Button>
            </div>
          ) : (
            <div>
              <Button size="sm" onClick={() => setConfirming(v.version)}>
                إلغاء المعاينة
              </Button>
            </div>
          ))}
        {command.error && <Notice tone="danger" title={message(command.error)} />}
      </div>
    </Panel>
  );
}
