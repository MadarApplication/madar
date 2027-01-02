'use client';
import {
  disputeChanged,
  ERRORS,
  ownerDisputes,
  type OwnerDisputes,
  type OwnerPortal as Portal,
  ownerPortal,
  type OwnerProperty,
  type OwnerRequest,
  viewingChanged,
} from '@madar/contracts';
import {
  Button,
  Figures,
  formatDate,
  KeyValues,
  Loading,
  Money,
  Notice,
  Panel,
  Skeleton,
  StatusTag,
  TextAreaField,
  TextField,
  type Tone,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, ApiFailure } from '../lib/api';
import { LoginFlow } from './login-flow';
import { Submission, useSubmissions } from './public-owner-add';
import { BrokerRequests, useBrokerRequests } from './public-representations';
import { showNumber } from './public-listing-text';
import { cairoDayOf } from './viewing-text';

export type OwnerPage = 'home' | 'properties' | 'requests' | 'protections' | 'agreement';

/** The public site is in Arabic only (D-31). */
const OPERATIONS = { rent: 'إيجار', sale: 'بيع' };
const TYPES = { company: 'شركة', individual: 'فرد' };
const SOURCES = { website: 'الموقع', phone: 'تليفون', whatsapp: 'واتساب', walk_in: 'زيارة' };
const STAGES: Record<OwnerRequest['stage'], { tone: Tone; label: string }> = {
  new: { tone: 'neutral', label: 'جديد' },
  contacted: { tone: 'neutral', label: 'بنتواصل' },
  qualified: { tone: 'info', label: 'مؤهل من مدار' },
  viewing_set: { tone: 'success', label: 'معاينة متحددة' },
  viewed: { tone: 'info', label: 'اتعاين' },
  negotiating: { tone: 'info', label: 'تفاوض' },
  deal: { tone: 'success', label: 'صفقة' },
  closed: { tone: 'neutral', label: 'اتقفل' },
};
const OFFERS: Record<OwnerProperty['offers'][number]['state'], { tone: Tone; label: string }> = {
  published: { tone: 'success', label: 'منشور' },
  reserved: { tone: 'warning', label: 'محجوز لصفقة' },
  unpublished: { tone: 'neutral', label: 'مش منشور' },
};
const ANSWERS = {
  agreed_initially: 'اتفقنا مبدئيًا',
  negotiating: 'التفاوض مستمر',
  no_agreement: 'ماتفقناش',
};
const PROTECTIONS: Record<Portal['protections'][number]['state'], { tone: Tone; label: string }> = {
  provisional: { tone: 'warning', label: 'مؤقتة' },
  active: { tone: 'success', label: 'سارية' },
  expired: { tone: 'neutral', label: 'انتهت' },
};
const OBJECTIONS: Record<OwnerDisputes['objections'][number]['state'], string> = {
  open: 'اعتراضك تحت المراجعة.',
  kept: 'مدار راجعت اعتراضك، والحماية مستمرة.',
  removed: 'مدار قبلت اعتراضك وشالت الحماية.',
};
const AGREEMENTS: Record<Portal['agreements'][number]['state'], { tone: Tone; label: string }> = {
  active: { tone: 'success', label: 'ساري' },
  revoked: { tone: 'neutral', label: 'ملغي' },
  voided: { tone: 'neutral', label: 'باطل' },
  expired: { tone: 'neutral', label: 'انتهى' },
};

const message = (error: Error) =>
  error instanceof ApiFailure && error.code !== 'OFFLINE'
    ? ERRORS[error.code].message
    : 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني';

const PATHS: Record<OwnerPage, string> = {
  home: '/owner',
  properties: '/owner/properties',
  requests: '/owner/requests',
  protections: '/owner/protections',
  agreement: '/owner/agreement',
};
const EMPTY: Record<OwnerPage, string> = {
  home: '',
  properties: 'مفيش عقارات موثقة بالرقم ده.',
  requests: 'لسه مفيش طلبات على عقاراتك.',
  protections: 'لسه مفيش عملاء محميين.',
  agreement: 'مفيش اتفاق متسجل بالرقم ده.',
};

export function OwnerPortal({ page }: { page: OwnerPage }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['owner-portal'],
    queryFn: () => api('GET', '/owner/portal', ownerPortal),
  });
  const code = error instanceof ApiFailure ? error.code : null;
  if (code === 'UNAUTHENTICATED' || code === 'SESSION_EXPIRED' || code === 'FORBIDDEN') {
    return <LoginFlow site="public" afterLogin={PATHS[page]} />;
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
  if (page === 'home') {
    return (
      <div className="flex flex-col gap-4">
        <BrokerRequests />
        <Home portal={data} />
      </div>
    );
  }
  if (page === 'protections') return <Protections portal={data} />;
  const items = {
    properties: data.properties.map((p) => (
      <div key={p.id} className="flex flex-col gap-2">
        <Property property={p} />
        <Completion propertyId={p.id} />
      </div>
    )),
    requests: data.requests.map((r) => <Request key={r.id} request={r} />),
    agreement: data.agreements.map((a) => <Agreement key={a.refNo} agreement={a} />),
  }[page];
  return (
    <div className="flex flex-col gap-4">
      {items.length === 0 ? <p className="text-muted">{EMPTY[page]}</p> : items}
      {page === 'properties' && <Sent />}
      {page === 'requests' && items.length > 0 && (
        <p className="text-caption text-muted">
          الطلب بيظهرلك بعد ما مدار تأهله، بنوع العميل ونشاطه ومصدره بس.
        </p>
      )}
    </div>
  );
}

/** What was sent and is not verified yet, and the way to send another. */
function Sent() {
  const { data } = useSubmissions();
  return (
    <>
      {data && data.submissions.length > 0 && (
        <>
          <h2 className="pt-2 font-semibold">عقارات بعتّها ولسه ما اتوثقتش</h2>
          {data.submissions.map((s) => (
            <Submission key={s.id} submission={s} />
          ))}
        </>
      )}
      <p>
        <a href="/owner/add" className="font-semibold text-accent-text underline">
          إضافة عقار
        </a>
      </p>
    </>
  );
}

/** The owner's objections, reports and what was revealed to them (BR-19, BR-63). */
function useDisputes() {
  return useQuery({
    queryKey: ['owner-disputes'],
    queryFn: () => api('GET', '/owner/disputes', ownerDisputes),
  });
}

function useDispute(done?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api('POST', path, disputeChanged, body),
    onSuccess: () => done?.(),
    onSettled: () => client.invalidateQueries({ queryKey: ['owner-disputes'] }),
  });
}

function Protections({ portal }: { portal: Portal }) {
  const { data, error } = useDisputes();
  // A removed protection is no longer in the list, and its answer still has to be read.
  const removed = data?.objections.filter(
    (o) =>
      o.state === 'removed' &&
      !portal.protections.some((p) => p.refNo === o.refNo && p.property === o.property),
  );
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info" title="العميل المحمي قدّمته مدار لعقار محدد">
        <p>أي اتفاق معه على العقار خلال المدة، من خلال مدار أو براها، تستحق عنه عمولة مدار.</p>
      </Notice>
      {error && <Notice tone="danger" title={message(error)} />}
      {data?.reveals.map((r) => (
        <Reveal key={r.claimRef} reveal={r} />
      ))}
      {portal.protections.length === 0 && !removed?.length && (
        <p className="text-muted">{EMPTY.protections}</p>
      )}
      {portal.protections.map((p) => (
        <Protection
          key={`${p.refNo}-${p.property}`}
          protection={p}
          objection={data?.objections.find((o) => o.refNo === p.refNo && o.property === p.property)}
          canObject={data !== undefined && p.state !== 'expired'}
        />
      ))}
      {removed?.map((o) => (
        <Panel key={`${o.refNo}-${o.property}`} title={o.property}>
          <p>
            <bdi dir="ltr" className="text-caption text-muted">
              {o.refNo}
            </bdi>
            <span className="block">{OBJECTIONS.removed}</span>
          </p>
        </Panel>
      ))}
    </div>
  );
}

function Reveal({ reveal: r }: { reveal: OwnerDisputes['reveals'][number] }) {
  return (
    <Panel title={`بيانات العميل · ${r.property}`}>
      <div className="flex flex-col gap-3">
        <p className="text-caption text-muted">
          اتكشفتلك بسبب مطالبة مفتوحة <bdi dir="ltr">{r.claimRef}</bdi>. تقدر تديها لمحاميك.
        </p>
        <KeyValues
          items={[
            { label: 'الاسم', value: r.name },
            { label: 'الرقم', value: <bdi dir="ltr">{r.phone.replace('+20', '0')}</bdi> },
            ...(r.acknowledgedAt
              ? [{ label: 'تاريخ الإقرار', value: formatDate(r.acknowledgedAt, 'ar') }]
              : []),
            ...(r.attendedAt
              ? [{ label: 'تاريخ حضور المعاينة', value: formatDate(r.attendedAt, 'ar') }]
              : []),
          ]}
        />
      </div>
    </Panel>
  );
}

/** A short reason in a form that opens only when asked for. */
function Telling({
  open,
  label,
  hint,
  path,
  field,
}: {
  open: string;
  label: string;
  hint: string;
  path: string;
  field: 'reason' | 'details';
}) {
  const [shown, setShown] = useState(false);
  const command = useDispute(() => setShown(false));
  if (!shown) {
    return (
      <div>
        <Button size="sm" onClick={() => setShown(true)}>
          {open}
        </Button>
      </div>
    );
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = new FormData(e.currentTarget).get(field) as string;
    command.mutate({ path, body: { [field]: text } });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <TextAreaField
        label={label}
        hint={hint}
        name={field}
        required
        minLength={3}
        maxLength={500}
      />
      {command.error && <Notice tone="danger" title={message(command.error)} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="primary" loading={command.isPending}>
          ابعت لمدار
        </Button>
        <Button size="sm" onClick={() => setShown(false)}>
          إلغاء
        </Button>
      </div>
    </form>
  );
}

function Completion({ propertyId }: { propertyId: string }) {
  const { data } = useDisputes();
  if (!data) return null;
  const last = data.reports.find((r) => r.propertyId === propertyId);
  return (
    <div className="flex flex-col gap-2">
      {last && (
        <p className="text-caption text-muted">
          بلاغ إتمام خارج مدار بتاريخ {formatDate(last.at, 'ar')}:{' '}
          {last.state === 'received' ? 'وصل لمدار وتحت المراجعة.' : 'مدار راجعته.'}
        </p>
      )}
      {last?.state !== 'received' && (
        <Telling
          open="الإبلاغ عن إتمام خارج مدار"
          label="العقار اتباع أو اتأجر براها: إيه اللي حصل؟"
          hint="فريق مدار هيراجع البلاغ. إرساله لوحده مابيوقفش الإعلانات."
          path={`/owner/properties/${propertyId}/completion-report`}
          field="details"
        />
      )}
    </div>
  );
}

/** What waits for the owner first, and then the four numbers. */
function Home({ portal }: { portal: Portal }) {
  const published = portal.properties
    .flatMap((p) => p.offers)
    .filter((o) => o.state === 'published').length;
  const brokers = useBrokerRequests().data?.requests ?? [];
  const waiting = [
    // The request itself is above, on this same page.
    ...brokers.map((r) => ({
      id: r.id,
      text: `رد على طلب الوسيط ${r.brokerName}`,
      href: `#broker-${r.id}`,
    })),
    ...portal.requests
      .filter((r) => r.canSendTimes)
      .map((r) => ({
        id: r.id,
        text: `ابعت مواعيد معاينة لطلب ${r.refNo}`,
        href: '/owner/requests',
      })),
    ...portal.requests
      .filter((r) => r.viewing?.state === 'attended' && !r.viewing.answer)
      .map((r) => ({
        id: r.id,
        text: `قول لنا إيه اللي حصل في معاينة ${r.refNo}`,
        href: '/owner/requests',
      })),
  ];
  return (
    <div className="flex flex-col gap-4">
      <Panel title="مستني منك">
        {waiting.length === 0 ? (
          <p className="text-muted">مفيش حاجة مستنياك دلوقتي.</p>
        ) : (
          <ul className="divide-y divide-line">
            {waiting.map((w) => (
              <li key={w.id}>
                <a href={w.href} className="block py-2 text-accent-text underline">
                  {w.text}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Figures
        label="ملخص"
        items={[
          { label: 'عقارات موثقة', value: portal.properties.length },
          { label: 'عروض منشورة', value: published },
          { label: 'طلبات واردة', value: portal.requests.length },
          {
            label: 'عملاء محميون',
            value: portal.protections.filter((p) => p.state !== 'expired').length,
          },
        ]}
      />
    </div>
  );
}

function Property({ property: p }: { property: OwnerProperty }) {
  return (
    <Panel title={p.title}>
      <div className="flex flex-col gap-3">
        <p className="text-caption text-muted">
          <bdi dir="ltr">{p.refNo}</bdi>
        </p>
        <KeyValues
          items={p.parts.map((c) => ({
            label: c.name,
            value: `${showNumber(c.areaM2)} م²${c.inDeal ? ' · مرتبط بصفقة' : ''}`,
          }))}
        />
        <ul aria-label="العروض" className="divide-y divide-line border-t border-line">
          {p.offers.map((o) => (
            <li key={o.refNo} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {o.name ?? 'العقار كله'} · {OPERATIONS[o.operation]} · {showNumber(o.areaM2)} م²
                {o.price && (
                  <>
                    {' '}
                    · <Money piastres={o.price} />
                  </>
                )}
                {o.shared && (
                  <span className="block text-caption text-muted">
                    بديل لعرض تاني بيشاركه نفس الجزء
                  </span>
                )}
              </span>
              <StatusTag tone={OFFERS[o.state].tone}>{OFFERS[o.state].label}</StatusTag>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

function useCommand() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api('POST', path, viewingChanged, body),
    // A refusal means the page is out of date, so it is read again either way.
    onSettled: () => client.invalidateQueries({ queryKey: ['owner-portal'] }),
  });
}

function Request({ request: r }: { request: OwnerRequest }) {
  const command = useCommand();
  return (
    <Panel title={`${TYPES[r.clientType]} · ${r.activity}`}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusTag tone={STAGES[r.stage].tone}>{STAGES[r.stage].label}</StatusTag>
          <span className="text-caption text-muted">
            <bdi dir="ltr">{r.refNo}</bdi> · {r.property} · المصدر: {SOURCES[r.source]}
          </span>
        </div>
        {r.viewing && (
          <p>
            المعاينة: {formatDate(r.viewing.startsAt, 'ar', 'time')}
            {r.viewing.state === 'attended' ? ' (تمت)' : ''}
          </p>
        )}
        {r.sentTimes && (
          <p className="text-caption text-muted">
            مواعيدك وصلت لمدار: {r.sentTimes.map((t) => formatDate(t, 'ar', 'time')).join('، ')}
          </p>
        )}
        {r.canSendTimes && <Times request={r} command={command} />}
        {r.viewing?.state === 'attended' &&
          (r.viewing.answer ? (
            <p className="text-caption text-muted">إفادتك: {ANSWERS[r.viewing.answer]}</p>
          ) : (
            <Feedback viewingId={r.viewing.id} command={command} />
          ))}
        {command.error && <Notice tone="danger" title={message(command.error)} />}
      </div>
    </Panel>
  );
}

function Feedback({
  viewingId,
  command,
}: {
  viewingId: string;
  command: ReturnType<typeof useCommand>;
}) {
  return (
    <div role="group" aria-label="إيه اللي حصل بعد المعاينة" className="flex flex-col gap-2">
      <p className="font-semibold">هل تم الاتفاق بعد المعاينة؟</p>
      <p className="text-caption text-muted">إجابتك إفادة لمدار، ومابتعملش صفقة.</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(ANSWERS) as (keyof typeof ANSWERS)[]).map((answer) => (
          <Button
            key={answer}
            size="sm"
            disabled={command.isPending}
            onClick={() =>
              command.mutate({ path: `/owner/viewings/${viewingId}/feedback`, body: { answer } })
            }
          >
            {ANSWERS[answer]}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Times only: the place is Madar's to set, so nothing typed here reaches the client (D-129). */
function Times({
  request: r,
  command,
}: {
  request: OwnerRequest;
  command: ReturnType<typeof useCommand>;
}) {
  const [rows, setRows] = useState(1);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const times = Array.from({ length: rows }, (_, i) => ({
      date: data[`date${i + 1}`],
      time: data[`time${i + 1}`],
    }));
    command.mutate({ path: `/owner/leads/${r.id}/times`, body: { times } });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="font-semibold">المواعيد اللي تناسبك للمعاينة</p>
      {Array.from({ length: rows }, (_, i) => i + 1).map((n) => (
        <div key={n} className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="اليوم"
            type="date"
            name={`date${n}`}
            min={cairoDayOf(new Date())}
            required
          />
          <TextField label="الساعة (بتوقيت القاهرة)" type="time" name={`time${n}`} required />
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="primary" loading={command.isPending}>
          ابعت المواعيد لمدار
        </Button>
        {rows < 3 && (
          <Button size="sm" onClick={() => setRows(rows + 1)}>
            موعد كمان
          </Button>
        )}
      </div>
    </form>
  );
}

function Protection({
  protection: p,
  objection,
  canObject,
}: {
  protection: Portal['protections'][number];
  objection: OwnerDisputes['objections'][number] | undefined;
  canObject: boolean;
}) {
  return (
    <Panel title={p.property}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusTag tone={PROTECTIONS[p.state].tone}>{PROTECTIONS[p.state].label}</StatusTag>
          <bdi dir="ltr" className="text-caption text-muted">
            {p.refNo}
          </bdi>
        </div>
        <KeyValues
          items={[
            { label: 'بدأت', value: formatDate(p.startsAt, 'ar') },
            { label: 'تنتهي', value: formatDate(p.endsAt, 'ar') },
            ...(p.deal ? [{ label: 'صفقة جارية', value: <bdi dir="ltr">{p.deal}</bdi> }] : []),
          ]}
        />
        {objection ? (
          <p className="text-caption text-muted">{OBJECTIONS[objection.state]}</p>
        ) : (
          canObject && (
            <Telling
              open="اعتراض على الحماية"
              label="سبب الاعتراض"
              hint="فريق مدار هيراجعه. الحماية مستمرة لحد القرار."
              path={`/owner/protections/${p.refNo}/objection`}
              field="reason"
            />
          )
        )}
      </div>
    </Panel>
  );
}

function Agreement({ agreement: a }: { agreement: Portal['agreements'][number] }) {
  return (
    <Panel title={a.property ?? 'كل عقاراتك'}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusTag tone={AGREEMENTS[a.state].tone}>{AGREEMENTS[a.state].label}</StatusTag>
          <bdi dir="ltr" className="text-caption text-muted">
            {a.refNo}
          </bdi>
        </div>
        <KeyValues
          items={[
            { label: 'العملية', value: OPERATIONS[a.operation] },
            { label: 'من', value: formatDate(a.startsAt, 'ar') },
            { label: 'إلى', value: formatDate(a.endsAt, 'ar') },
          ]}
        />
        <p className="whitespace-pre-line">{a.text ?? 'اتفاق على ورقة موقعة، محفوظة عند مدار.'}</p>
      </div>
    </Panel>
  );
}
