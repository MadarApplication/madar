'use client';
import {
  type BrokerPortal as Portal,
  brokerPortal,
  type DealStage,
  myReferrals,
  type MyReferrals,
  referenceResponse,
} from '@madar/contracts';
import {
  Button,
  Figures,
  formatDate,
  KeyValues,
  Loading,
  Notice,
  Panel,
  Skeleton,
  StatusTag,
  type Tone,
} from '@madar/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiFailure } from '../lib/api';
import { LoginFlow } from './login-flow';
import { showNumber } from './public-listing-text';
import { AddForm, message, Submission } from './public-owner-add';

export type BrokerPage = 'home' | 'properties' | 'add' | 'deals';

/** The public site is in Arabic only (D-31). */
const PATHS: Record<BrokerPage, string> = {
  home: '/broker',
  properties: '/broker/properties',
  add: '/broker/add',
  deals: '/broker/deals',
};
const OPERATIONS = { rent: 'إيجار', sale: 'بيع' };
const TYPES = { company: 'شركة', individual: 'فرد' };
const REPRESENTATION: Record<
  Portal['properties'][number]['representation'],
  { tone: Tone; label: string }
> = {
  waiting: { tone: 'warning', label: 'بانتظار كود المالك' },
  confirmed: { tone: 'success', label: 'المالك أكّد' },
  declined: { tone: 'danger', label: 'المالك رفض' },
  ended: { tone: 'neutral', label: 'التمثيل انتهى' },
};
const STATES: Record<
  NonNullable<Portal['properties'][number]['state']>,
  { tone: Tone; label: string }
> = {
  received: { tone: 'info', label: 'وصلنا، وفريق مدار بيكمّله' },
  checking: { tone: 'warning', label: 'بانتظار التحقق' },
  needs_more: { tone: 'warning', label: 'محتاج استكمال' },
  verified: { tone: 'success', label: 'متحقَّق' },
};
const STAGES: Record<string, string> = {
  new: 'جديد',
  contacted: 'بنتواصل',
  qualified: 'مؤهل من مدار',
  viewing_set: 'معاينة متحددة',
  viewed: 'اتعاين',
  negotiating: 'تفاوض',
  deal: 'صفقة',
  closed: 'اتقفل',
};
const DEALS: Record<DealStage, { tone: Tone; label: string }> = {
  preliminary: { tone: 'info', label: 'اتفاق مبدئي' },
  documentation: { tone: 'info', label: 'توثيق' },
  completed: { tone: 'success', label: 'تمت' },
  not_completed: { tone: 'neutral', label: 'لم تتم' },
  cancelled: { tone: 'neutral', label: 'ملغاة' },
};
const REFERRALS: Record<MyReferrals['referrals'][number]['state'], { tone: Tone; label: string }> =
  {
    received: { tone: 'info', label: 'وصلنا' },
    following: { tone: 'info', label: 'بنتابع مع المالك' },
    agreed: { tone: 'success', label: 'المالك وافق' },
    added: { tone: 'success', label: 'العقار اتضاف' },
    closed: { tone: 'neutral', label: 'اتقفل' },
  };

const signedOut = (error: Error | null) =>
  error instanceof ApiFailure && ['UNAUTHENTICATED', 'SESSION_EXPIRED'].includes(error.code);

function Failed({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <Notice tone="danger" title={message(error)}>
      <Button size="sm" onClick={retry}>
        جرّب تاني
      </Button>
    </Notice>
  );
}

const waiting = (
  <Loading>
    <Skeleton className="h-40" />
  </Loading>
);

function usePortal(broker: boolean) {
  return useQuery({
    queryKey: ['broker-portal'],
    queryFn: () => api('GET', '/broker/portal', brokerPortal),
    enabled: broker,
  });
}

/**
 * The broker portal (spec 2.3). A registered broker sees every page. Anyone else sees their own
 * referrals, and is told what the other pages need (BR-32).
 */
export function BrokerPortal({ page }: { page: BrokerPage }) {
  const me = useQuery({
    queryKey: ['my-referrals'],
    queryFn: () => api('GET', '/me/referrals', myReferrals),
  });
  const portal = usePortal(me.data?.broker === true);
  if (signedOut(me.error)) return <LoginFlow site="public" afterLogin={PATHS[page]} />;
  if (me.error) return <Failed error={me.error} retry={() => void me.refetch()} />;
  if (!me.data) return waiting;
  if (!me.data.broker) {
    return page === 'home' ? (
      <div className="flex flex-col gap-4">
        <Registration />
        <Referrals referrals={me.data.referrals} />
      </div>
    ) : (
      <Registration />
    );
  }
  if (portal.error) return <Failed error={portal.error} retry={() => void portal.refetch()} />;
  if (!portal.data) return waiting;
  if (page === 'add') return <Add portal={portal.data} />;
  if (page === 'properties') return <Properties portal={portal.data} />;
  if (page === 'deals') return <Deals portal={portal.data} />;
  return (
    <div className="flex flex-col gap-4">
      <Figures
        label="ملخص"
        items={[
          { label: 'عقاراتي', value: showNumber(portal.data.properties.length) },
          {
            label: 'بانتظار المالك',
            value: showNumber(
              portal.data.properties.filter((p) => p.representation === 'waiting').length,
            ),
          },
          { label: 'صفقاتي', value: showNumber(portal.data.deals.length) },
        ]}
      />
      <Referrals referrals={me.data.referrals} />
    </div>
  );
}

function Registration() {
  return (
    <Notice tone="info" title="متاح للسمسار المقيّد">
      <p>
        إضافة العقارات وتمثيل الملاك للسمسار اللي مدار راجعت قيده.{' '}
        <a href="/account" className="font-semibold underline">
          ابعت طلب قيد من حسابك
        </a>
        .
      </p>
    </Notice>
  );
}

function Referrals({ referrals }: { referrals: MyReferrals['referrals'] }) {
  return (
    <>
      <h2 className="pt-2 font-semibold">ترشيحاتي</h2>
      {referrals.length === 0 && <p className="text-muted">لسه مارشّحتش عقار.</p>}
      {referrals.map((r) => (
        <Panel key={r.refNo} title={`${r.type} في ${r.area}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusTag tone={REFERRALS[r.state].tone}>{REFERRALS[r.state].label}</StatusTag>
            <span className="text-caption text-muted">
              <bdi dir="ltr">{r.refNo}</bdi>
              {r.operation ? ` · ${OPERATIONS[r.operation]}` : ''} · {formatDate(r.createdAt, 'ar')}
            </span>
          </div>
        </Panel>
      ))}
      <p>
        <a href="/refer" className="font-semibold text-accent-text underline">
          رشّح عقار
        </a>
      </p>
    </>
  );
}

function Property({ property: p }: { property: Portal['properties'][number] }) {
  return (
    <Submission
      list="broker-portal"
      submission={{ ...p, name: p.name ?? p.title, state: p.state ?? 'verified' }}
      tags={
        <>
          <StatusTag tone={REPRESENTATION[p.representation].tone}>
            {REPRESENTATION[p.representation].label}
          </StatusTag>
          {p.state && <StatusTag tone={STATES[p.state].tone}>{STATES[p.state].label}</StatusTag>}
          {p.published && <StatusTag tone="success">منشور</StatusTag>}
        </>
      }
    />
  );
}

function Properties({ portal }: { portal: Portal }) {
  return (
    <div className="flex flex-col gap-4">
      {portal.properties.length === 0 && <p className="text-muted">لسه ماضفتش عقار.</p>}
      {portal.properties.map((p) => (
        <Property key={p.id} property={p} />
      ))}
      {portal.requests.length > 0 && (
        <>
          <h2 className="pt-2 font-semibold">الطلبات على عقاراتك</h2>
          {portal.requests.map((r) => (
            <Panel key={r.refNo} title={r.property}>
              <KeyValues
                items={[
                  { label: 'رقم الطلب', value: <bdi dir="ltr">{r.refNo}</bdi> },
                  { label: 'نوع العميل', value: TYPES[r.clientType] },
                  { label: 'النشاط', value: r.activity },
                  { label: 'المرحلة', value: STAGES[r.stage] ?? r.stage },
                ]}
              />
            </Panel>
          ))}
          <p className="text-caption text-muted">
            مدار هي اللي بتتعامل مع العميل. بتشوف نوعه ونشاطه ومرحلة الطلب بس.
          </p>
        </>
      )}
    </div>
  );
}

function Deals({ portal }: { portal: Portal }) {
  if (portal.deals.length === 0) return <p className="text-muted">لسه مفيش صفقات على عقاراتك.</p>;
  return (
    <div className="flex flex-col gap-4">
      {portal.deals.map((d) => (
        <Panel key={d.refNo} title={d.property}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusTag tone={DEALS[d.stage].tone}>{DEALS[d.stage].label}</StatusTag>
            <span className="text-caption text-muted">
              <bdi dir="ltr">{d.refNo}</bdi> · {OPERATIONS[d.operation]} · دورك: الوسيط
            </span>
          </div>
        </Panel>
      ))}
    </div>
  );
}

function Add({ portal }: { portal: Portal }) {
  const reference = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
  const [mode, setMode] = useState<'whole' | 'parts' | null>(null);
  const [sent, setSent] = useState<{ id: string | null } | null>(null);
  if (reference.error) {
    return <Failed error={reference.error} retry={() => void reference.refetch()} />;
  }
  if (!reference.data) return waiting;
  const again = (
    <div>
      <Button
        size="sm"
        onClick={() => {
          setSent(null);
          setMode(null);
        }}
      >
        إضافة عقار آخر
      </Button>
    </div>
  );
  if (sent) {
    const property = portal.properties.find((p) => p.id === sent.id);
    return (
      <div className="flex flex-col gap-4">
        {sent.id === null ? (
          <Notice tone="info" title="ماقدرناش نستقبل العقار ده من البوابة">
            <p>كلّم فريق مدار عشان يراجعه معاك.</p>
          </Notice>
        ) : (
          <Notice tone="success" title="اتبعت طلب الموافقة للمالك">
            <p>ضيف الصور ومستند الملكية من هنا. العقار مابينزلش قبل موافقة المالك وتحقق مدار.</p>
          </Notice>
        )}
        {property && <Property property={property} />}
        {again}
      </div>
    );
  }
  if (!mode) {
    return (
      <Panel title="هتعرض العقار إزاي؟">
        <div className="grid gap-3 sm:grid-cols-2">
          <Button onClick={() => setMode('whole')}>العقار كله</Button>
          <Button onClick={() => setMode('parts')}>أجزاء منه</Button>
        </div>
      </Panel>
    );
  }
  return (
    <AddForm
      broker
      mode={mode}
      reference={reference.data}
      knownName={null}
      onBack={() => setMode(null)}
      onSent={(id) => setSent({ id })}
    />
  );
}
