'use client';
import {
  ActionLink,
  ActionList,
  cn,
  EmptyState,
  type Figure,
  Figures,
  formatDate,
  Money,
  PageBody,
  PageHeader,
  Panel,
  RequestMap,
  Segmented,
  Sparkline,
  StatusTag,
  Timeline,
  TrendChart,
  useLang,
} from '@madar/ui';
import {
  ArrowDown,
  ArrowUp,
  ClipboardCheck,
  Clock3,
  Handshake,
  ShieldCheck,
  UserRoundPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useAddress } from '../../../../lib/list-address';
import { DesignFrame } from '../../design-frame';
import { demoMe } from '../../work/cast';
import { useDealNames } from '../../work/deal-parts';
import {
  FOUR,
  type Four,
  fourNumbers,
  money,
  type Period,
  waiting,
  weekly,
} from '../../work/metrics';
import type { PersonKey, Stage, WorkRequest } from '../../work/model';
import { AREA_KEYS, inboxCount, useNames } from '../../work/names';
import { isLate, protectionEnds, whyNotConfirm, whyNotSecondReview } from '../../work/rules';
import { useWork } from '../../work/store';
import { at, daysFromToday, NOW } from '../../work/time';

const ME = 'noha';
const SIDE_BY_SIDE = 'grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]';

/** What needs a person today comes first, and the figures after it. */
export function TodayScreen() {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const [params, change] = useAddress();
  const period: Period = params.get('period') === '30' ? 30 : 7;
  const tasks = useTasks();
  return (
    <DesignFrame
      title={n.say('الرئيسية', 'Home')}
      current="/design/today"
      me={demoMe(ME, lang === 'en')}
      counts={{ inbox: inboxCount(n, work.requests) }}
    >
      <PageBody>
        <PageHeader
          title={n.say(`صباح الخير يا ${n.first(ME)}`, `Good morning, ${n.first(ME)}`)}
          description={formatDate(NOW, lang, 'day')}
          actions={
            <Segmented
              label={n.say('فترة الأرقام', 'Period of the figures')}
              value={String(period) as '7' | '30'}
              options={[
                { value: '7', label: n.say('آخر 7 أيام', 'Last 7 days') },
                { value: '30', label: n.say('آخر 30 يوم', 'Last 30 days') },
              ]}
              onChange={(value) => change({ period: value === '30' ? value : null })}
            />
          }
        />
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
            <Panel
              flush
              className="flex flex-col"
              title={n.say('مستني منك', 'Waiting for you')}
              aside={tasks.length > 0 && tasks.length}
            >
              {tasks.length === 0 ? (
                <EmptyState title={n.say('مفيش حاجة مستنياك', 'Nothing is waiting for you')} />
              ) : (
                // The rows share the height of the map beside them.
                <div className="flex-1 border-t border-line *:grid *:h-full *:auto-rows-fr [&_a]:h-full">
                  <ActionList>
                    {tasks.map((t) => (
                      <li key={t.href}>
                        <ActionLink as={Link} {...t} />
                      </li>
                    ))}
                  </ActionList>
                </div>
              )}
            </Panel>
            <OpenRequests />
          </div>
          <Numbers period={period} />
          <Commissions />
          <div className={SIDE_BY_SIDE}>
            <Trend />
            <TodayViewings />
          </div>
          <div className={SIDE_BY_SIDE}>
            <Breakdown period={period} />
            <Activity />
          </div>
        </div>
      </PageBody>
    </DesignFrame>
  );
}

/** Only what this person may do. A review of a property that they added is not on the list. */
function useTasks() {
  const n = useNames();
  const { work } = useWork();
  const names = useDealNames();
  const w = waiting(work);
  const tasks: { icon: typeof Clock3; title: string; text: string; href: string }[] = [];

  const reviews = w.second
    .filter((p) => whyNotSecondReview(p, ME) === null)
    .sort((a, b) => a.first!.at.localeCompare(b.first!.at));
  const oldest = reviews[0];
  if (oldest) {
    const waits = n.ago(oldest.first!.at);
    tasks.push({
      icon: ClipboardCheck,
      title:
        reviews.length === 1
          ? n.say(`مراجعة تانية: ${n.p(oldest.name)}`, `Second review: ${n.p(oldest.name)}`)
          : n.say(
              `${reviews.length} عقارات مستنية مراجعتك التانية`,
              `${reviews.length} properties await your second review`,
            ),
      text: n.say(
        `الأقدم مستني ${waits}: ${n.p(oldest.name)}`,
        `Oldest, ${waits}: ${n.p(oldest.name)}`,
      ),
      href: `/design/properties?state=second&property=${oldest.ref}`,
    });
  }
  for (const d of work.deals.filter((d) => whyNotConfirm(d, ME) === null)) {
    tasks.push({
      icon: Handshake,
      title: n.say(`تأكيد اكتمال ${names.title(d)}`, `Confirm completion: ${names.property(d)}`),
      text: n.say('العقد وأول دفعة مرفوعين', 'The contract and the first payment are in'),
      href: `/design/deals/${d.ref}`,
    });
  }
  if (w.unassigned.length > 0) {
    const areas = AREA_KEYS.filter((a) => w.unassigned.some((r) => r.area === a));
    tasks.push({
      icon: UserRoundPlus,
      title: n.say(
        `${w.unassigned.length} طلبات من غير مسؤول`,
        `${w.unassigned.length} requests with nobody in charge`,
      ),
      text: areas.map(n.area).join(n.join),
      href: '/design/inbox?who=nobody&view=table',
    });
  }
  const ending = w.acks
    .map((request) => ({ request, days: daysFromToday(protectionEnds(request)!) }))
    .filter(({ days }) => days >= 0 && days <= 2)
    .sort((a, b) => a.days - b.days)[0];
  if (ending) {
    const { request, days } = ending;
    tasks.push({
      icon: ShieldCheck,
      title: n.say(
        `حماية مؤقتة هتخلص: ${n.p(request.activity)}`,
        `Provisional protection ends: ${n.p(request.activity)}`,
      ),
      text: n.say(
        `بتخلص ${n.due(protectionEnds(request)!)}، والإقرار لسه معلّق`,
        `${days === 0 ? 'Ends today' : `Ends ${n.due(protectionEnds(request)!).toLowerCase()}`}, and the ACK is still pending`,
      ),
      href: `/design/inbox?ack=pending&request=${request.ref}`,
    });
  }
  if (w.late.length > 0) {
    const days = Math.max(...w.late.map((r) => -daysFromToday(r.followUpAt!)));
    tasks.push({
      icon: Clock3,
      title: n.say(
        `${w.late.length} متابعات متأخرة في الفريق`,
        `${w.late.length} late follow-ups in the team`,
      ),
      text: n.say(`الأقدم ${n.due(at(-days))}`, `Oldest: ${n.due(at(-days))}`),
      href: '/design/inbox?due=late&view=table',
    });
  }
  return tasks;
}

const RINGS: { id: string; stages: Stage[] }[] = [
  { id: 'start', stages: ['new', 'contacted'] },
  { id: 'qualified', stages: ['qualified'] },
  { id: 'viewing', stages: ['scheduled', 'viewed'] },
  { id: 'negotiation', stages: ['negotiation'] },
  { id: 'deal', stages: ['deal'] },
];

function OpenRequests() {
  const n = useNames();
  const { work } = useWork();
  const [asTable, setAsTable] = useState(false);
  const { open, late, unassigned } = waiting(work);
  const labels: Record<string, string> = {
    start: n.say('جديد وتواصل', 'New, contacted'),
    qualified: n.stage('qualified'),
    viewing: n.say('معاينة', 'Viewing'),
    negotiation: n.stage('negotiation'),
    deal: n.stage('deal'),
  };
  const mark = (r: WorkRequest) => (!r.assignee ? 'free' : isLate(r) ? 'late' : 'onTime');
  const rings = RINGS.map(({ id, stages }) => ({
    id,
    label: labels[id]!,
    requests: open
      .filter((r) => stages.includes(r.stage))
      .map((r) => ({ id: r.ref, name: n.p(r.activity), area: r.area, mark: mark(r) }) as const),
  }));
  const areas = AREA_KEYS.map((id) => ({ id, label: n.area(id) }));
  return (
    <section className="flex min-w-0 flex-col rounded-panel bg-frame px-4.5 pt-3.5 pb-4.5 text-on-frame on-frame">
      <div className="flex items-center justify-between gap-4 pb-3">
        <h2 className="text-section font-semibold">
          {n.say('الطلبات المفتوحة', 'Open requests')}{' '}
          <span className="tabular ms-1 text-caption font-normal text-on-frame-muted">
            {open.length}
          </span>
        </h2>
        <button
          type="button"
          onClick={() => setAsTable(!asTable)}
          className="-me-2 min-h-11 rounded-control px-2 text-caption text-on-frame-muted transition-colors hover:text-on-frame md:min-h-7"
        >
          {asTable ? n.say('خريطة', 'Map') : n.say('جدول', 'Table')}
        </button>
      </div>
      {asTable ? (
        <CountTable
          onFrame
          caption={n.say('الطلبات المفتوحة بالمرحلة والمنطقة', 'Open requests by stage and area')}
          columns={[n.say('المرحلة', 'Stage'), ...areas.map((a) => a.label), n.say('الكل', 'All')]}
          rows={rings.map((ring) => ({
            name: ring.label,
            counts: [
              ...areas.map((a) => ring.requests.filter((r) => r.area === a.id).length),
              ring.requests.length,
            ],
          }))}
        />
      ) : (
        <div className="my-auto">
          <RequestMap
            summary={n.say(
              `${open.length} طلب مفتوح. ${rings.map((r) => `${r.label}: ${r.requests.length}`).join('، ')}. ${late.length} متأخرين و${unassigned.length} من غير مسؤول.`,
              `${open.length} open requests. ${rings.map((r) => `${r.label}: ${r.requests.length}`).join(', ')}. ${late.length} are late and ${unassigned.length} have nobody in charge.`,
            )}
            rings={rings}
            areas={areas}
            marks={{
              onTime: n.say('في ميعاده', 'On time'),
              late: n.say('متأخر', 'Late'),
              free: n.say('من غير مسؤول', 'Nobody in charge'),
            }}
          />
        </div>
      )}
    </section>
  );
}

function useFourNames(): Record<Four, string> {
  const { say } = useNames();
  return {
    verified: say('عقارات اتوثقت', 'Properties verified'),
    qualified: say('طلبات مؤهلة', 'Requests qualified'),
    viewings: say('معاينات تمت', 'Viewings attended'),
    deals: say('صفقات اكتملت', 'Deals completed'),
  };
}

function Numbers({ period }: { period: Period }) {
  const n = useNames();
  const { work } = useWork();
  const names = useFourNames();
  const { now, series } = fourNumbers(work, period);
  const items: Figure[] = FOUR.map((key) => {
    const before = series[key].at(-2) ?? 0;
    const more = now[key] - before;
    const than = n.say(
      `الـ${period} ${period === 7 ? 'أيام' : 'يوم'} اللي قبلهم`,
      `the ${period} days before`,
    );
    const Way = more > 0 ? ArrowUp : ArrowDown;
    return {
      label: names[key],
      value: now[key],
      aside: <Sparkline values={series[key]} />,
      note:
        more === 0 ? (
          n.say(`زي ${than}`, `Same as ${than}`)
        ) : (
          <span className="flex items-start gap-1">
            <Way
              aria-hidden
              className={cn('mt-0.75 size-3.5 shrink-0', more > 0 ? 'text-success' : 'text-danger')}
            />
            {more > 0
              ? n.say(`${more} أكتر من ${than}`, `${more} more than ${than}`)
              : n.say(`${-more} أقل من ${than}`, `${-more} fewer than ${than}`)}
          </span>
        ),
    };
  });
  return <Figures label={n.say('الأرقام الأربعة', 'The four numbers')} items={items} />;
}

function Commissions() {
  const n = useNames();
  const { work } = useWork();
  const sums = money(work);
  return (
    <Panel
      flush
      title={n.say('العمولات', 'Commissions')}
      aside={
        <Link href="/design/deals" className="font-medium text-accent-text hover:underline">
          {n.say('كل الصفقات', 'All deals')}
        </Link>
      }
    >
      <Figures
        framed={false}
        label={n.say('العمولات', 'Commissions')}
        items={[
          {
            label: n.say('متوقعة', 'Expected'),
            value: <Money piastres={sums.expected} />,
            note: n.say('صافي، قبل الضريبة', 'Net, before VAT'),
          },
          {
            label: n.say('معتمدة ولسه ما اتحصلتش', 'Approved, not collected yet'),
            value: <Money piastres={sums.uncollected} />,
            note: n.say('إجمالي، بالضريبة', 'Gross, with VAT'),
          },
          {
            label: n.say('اتحصّلت في آخر 30 يوم', 'Collected in the last 30 days'),
            value: <Money piastres={sums.collected} />,
            note: n.say('إجمالي، بالضريبة', 'Gross, with VAT'),
          },
        ]}
      />
    </Panel>
  );
}

interface Week {
  id: string;
  label: string;
  qualified: number;
  viewings: number;
}
function Trend() {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const [asTable, setAsTable] = useState(false);
  const { qualified, viewings } = weekly(work);
  const last = qualified.length - 1;
  const weeks: Week[] = qualified.map((q, i) => ({
    id: String(i),
    label:
      i === last
        ? n.say('آخر 7 أيام', 'Last 7 days')
        : formatDate(at((i - last) * 7), lang, 'short'),
    qualified: q,
    viewings: viewings[i]!,
  }));
  const names = useFourNames();
  const title = n.say(
    'الطلبات المؤهلة والمعاينات في 12 أسبوع',
    'Qualified requests and viewings, 12 weeks',
  );
  return (
    <Panel
      title={title}
      aside={
        <button
          type="button"
          onClick={() => setAsTable(!asTable)}
          className="-me-2 min-h-11 rounded-control px-2 transition-colors hover:text-ink md:min-h-7"
        >
          {asTable ? n.say('رسم', 'Chart') : n.say('جدول', 'Table')}
        </button>
      }
    >
      {asTable ? (
        <CountTable
          caption={title}
          columns={[n.say('الأسبوع لحد', 'Week to'), names.qualified, names.viewings]}
          rows={[...weeks]
            .reverse()
            .map((w) => ({ name: w.label, counts: [w.qualified, w.viewings] }))}
        />
      ) : (
        <TrendChart
          summary={n.say(
            `الطلبات المؤهلة من ${qualified[0]} لـ${qualified[last]} في الأسبوع، والمعاينات من ${viewings[0]} لـ${viewings[last]}.`,
            `Qualified requests went from ${qualified[0]} to ${qualified[last]} a week, and viewings from ${viewings[0]} to ${viewings[last]}.`,
          )}
          points={weeks.map((w) => w.label)}
          series={[
            { id: 'qualified', label: names.qualified, values: qualified },
            { id: 'viewings', label: names.viewings, values: viewings },
          ]}
        />
      )}
    </Panel>
  );
}

function TodayViewings() {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const { today } = waiting(work);
  return (
    <Panel
      title={n.say('معاينات النهارده', 'Today’s viewings')}
      aside={
        <Link href="/design/viewings" className="font-medium text-accent-text hover:underline">
          {n.say('كل المعاينات', 'All viewings')}
        </Link>
      }
    >
      {today.length === 0 ? (
        <p className="text-muted">{n.say('مفيش معاينات النهارده.', 'No viewings today.')}</p>
      ) : (
        <ul>
          {today.map((v) => {
            const property = work.properties.find((p) => p.ref === v.property)!;
            const request = work.requests.find((r) => r.ref === v.request)!;
            const { tone, label } =
              v.state === 'attended' ? n.viewingState(v.state) : n.ack(request.ack);
            return (
              <li
                key={v.ref}
                className="grid grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3.5 gap-y-1.5 border-t border-line py-3.5 first:border-t-0 sm:grid-cols-[4.25rem_minmax(0,1fr)_auto]"
              >
                <span className="tabular font-medium whitespace-nowrap">
                  {formatDate(v.at, lang, 'clock')}
                </span>
                <div>
                  <Link
                    href={`/design/viewings?viewing=${v.ref}`}
                    className="font-medium hover:underline"
                  >
                    {n.p(property.name)}
                  </Link>
                  <p className="text-caption text-muted">
                    {[n.person(v.by), n.area(property.area)].join(n.join)}
                  </p>
                </div>
                <div className="max-sm:col-start-2">
                  <StatusTag tone={tone}>{label}</StatusTag>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** Names down, counts across. It is short enough to stay a table on a phone. */
function CountTable({
  caption,
  columns,
  rows,
  onFrame = false,
}: {
  caption: string;
  /** The first one is for the names. */
  columns: string[];
  rows: { name: string; counts: number[] }[];
  onFrame?: boolean;
}) {
  const quiet = onFrame ? 'text-on-frame-muted' : 'text-muted';
  const cell = cn('border-t py-2.75', onFrame ? 'border-frame-line' : 'border-line');
  return (
    <table className="w-full">
      <caption className="sr-only">{caption}</caption>
      <thead className={cn('text-caption', quiet)}>
        <tr>
          {columns.map((c, i) => (
            <th
              key={c}
              scope="col"
              className={cn(
                'pb-2 align-bottom font-normal',
                i === 0 ? 'text-start' : 'ps-2 text-end',
              )}
            >
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name}>
            <th scope="row" className={cn(cell, 'text-start font-normal')}>
              {r.name}
            </th>
            {r.counts.map((count, i) => (
              <td
                key={columns[i + 1]}
                className={cn(cell, 'tabular ps-2 text-end', count === 0 && quiet)}
              >
                {count}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The same four numbers, for whoever has to act on them. */
function Breakdown({ period }: { period: Period }) {
  const n = useNames();
  const { work } = useWork();
  const names = useFourNames();
  const [by, setBy] = useState<'area' | 'person'>('area');
  const { areas, people } = fourNumbers(work, period);
  const rows =
    by === 'area'
      ? AREA_KEYS.map((a) => ({ name: n.area(a), counts: areas[a] }))
      : [...people]
          .map(([key, counts]) => ({ name: n.person(key), counts }))
          .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Panel
      title={
        period === 7
          ? n.say('توزيع آخر 7 أيام', 'The last 7 days, divided')
          : n.say('توزيع آخر 30 يوم', 'The last 30 days, divided')
      }
      aside={
        <Segmented
          label={n.say('التوزيع حسب', 'Divided by')}
          value={by}
          options={[
            { value: 'area', label: n.say('المنطقة', 'Area') },
            { value: 'person', label: n.say('الموظف', 'Person') },
          ]}
          onChange={setBy}
        />
      }
    >
      <CountTable
        caption={FOUR.map((k) => names[k]).join(n.join)}
        columns={[
          by === 'area' ? n.say('المنطقة', 'Area') : n.say('الموظف', 'Person'),
          n.say('موثقة', 'Verified'),
          n.say('مؤهلة', 'Qualified'),
          n.say('معاينات', 'Viewings'),
          n.say('صفقات', 'Deals'),
        ]}
        rows={rows.map((r) => ({ name: r.name, counts: FOUR.map((k) => r.counts[k]) }))}
      />
    </Panel>
  );
}

/** What was done, and under it who did it. The acts are nouns, which suit everybody in Arabic. */
function Activity() {
  const n = useNames();
  const { work } = useWork();
  const names = useDealNames();
  const lines: { at: string; by: PersonKey; what: string; to: string; href: string }[] = [];
  for (const d of work.deals) {
    const deal = { to: names.title(d), href: `/design/deals/${d.ref}` };
    for (const r of d.receipts) lines.push({ ...r, what: n.say('تحصيل', 'Receipt'), ...deal });
    for (const v of d.versions) {
      lines.push({
        ...v,
        what: n.say(`نسخة ${v.no} من العقد`, `Contract version ${v.no}`),
        ...deal,
      });
    }
    if (d.confirmed) {
      lines.push({ ...d.confirmed, what: n.say('تأكيد اكتمال', 'Completion confirmed'), ...deal });
    }
  }
  for (const p of work.properties) {
    const property = { to: n.p(p.name), href: `/design/properties?property=${p.ref}` };
    lines.push({ ...p.added, what: n.say('عقار جديد', 'New property'), ...property });
    if (p.first) {
      lines.push({ ...p.first, what: n.say('مراجعة أولى', 'First review'), ...property });
    }
    if (p.second) {
      lines.push({ ...p.second, what: n.say('مراجعة تانية', 'Second review'), ...property });
    }
  }
  for (const r of work.requests) {
    if (!r.qualifiedAt) continue;
    lines.push({
      at: r.qualifiedAt,
      by: 'hoda',
      what: n.say('طلب اتأهل', 'Request qualified'),
      to: n.p(r.activity),
      href: `/design/inbox?request=${r.ref}`,
    });
  }
  const label = n.say('آخر اللي حصل', 'Latest activity');
  return (
    <Panel title={label}>
      <Timeline
        label={label}
        items={lines
          .filter((l) => l.at <= NOW)
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, 5)
          .map((l) => ({
            id: l.what + l.href,
            title: (
              <Link href={l.href} className="hover:underline">
                {`${l.what}: ${l.to}`}
              </Link>
            ),
            detail: n.person(l.by),
            when: n.ago(l.at),
          }))}
      />
    </Panel>
  );
}
