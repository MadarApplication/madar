'use client';
import {
  commissionPage,
  home,
  type Home,
  type LEAD_STAGES,
  salesReport,
  viewingsWeek,
} from '@madar/contracts';
import {
  ActionLink,
  ActionList,
  ErrorState,
  Figures,
  formatDate,
  Loading,
  Money,
  Panel,
  RequestMap,
  Skeleton,
  useLang,
} from '@madar/ui';
import { useQuery } from '@tanstack/react-query';
import {
  Banknote,
  Building2,
  CalendarCheck,
  Handshake,
  type LucideIcon,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { useAreaName, useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useMe } from './staff-shell';
import { useAreas } from './staff-view';

interface Item {
  href: string;
  title: string;
  text: string;
}

/** One block: a few rows, each leading to where the work is done. */
function Block({
  title,
  icon,
  total,
  items,
}: {
  title: string;
  icon: LucideIcon;
  total: number;
  items: Item[];
}) {
  const { home: words } = useWords();
  return (
    <Panel title={title} aside={total > 0 && total} flush>
      {items.length === 0 ? (
        <p className="px-4.5 pb-4 text-caption text-muted">{words.noneHere}</p>
      ) : (
        <ActionList>
          {items.map((item) => (
            <li key={item.href}>
              <ActionLink as={Link} icon={icon} {...item} />
            </li>
          ))}
        </ActionList>
      )}
      {total > items.length && (
        <p className="border-t border-line px-4.5 py-2 text-caption text-muted">
          {words.more(total - items.length)}
        </p>
      )}
    </Panel>
  );
}

const cairoDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const daysBefore = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

export function HomeBlocks() {
  const failureText = useFailureText();
  const { data, error, refetch } = useQuery({
    queryKey: ['home'],
    queryFn: () => api('GET', '/home', home),
  });
  if (error instanceof ApiFailure) {
    return (
      <Panel>
        <ErrorState
          message={failureText(error)}
          requestId={error.requestId}
          onRetry={() => void refetch()}
        />
      </Panel>
    );
  }
  if (!data) {
    return (
      <Loading>
        <Skeleton className="h-40" />
      </Loading>
    );
  }
  return <Blocks data={data} />;
}

/** In the order of the design: what is late or unowned first, figures and the map last. */
function Blocks({ data }: { data: Home }) {
  const words = useWords();
  const lang = useLang();
  const { roles } = useMe();
  const w = words.home;
  const day = (value: string) => formatDate(`${value}T12:00:00Z`, lang, 'short');
  const leads = (
    title: string,
    block: Home['overdue'],
    say: (value: string) => string,
    icon: LucideIcon = UserRound,
  ) =>
    block && (
      <Block
        title={title}
        icon={icon}
        total={block.total}
        items={block.items.map((l) => ({
          href: `/inbox/${l.id}`,
          title: l.name,
          text: [l.areaName, l.date && say(l.date)].filter(Boolean).join(words.join),
        }))}
      />
    );
  return (
    <>
      {leads(w.overdue, data.overdue, (d) => w.followUp(day(d)))}
      {leads(w.unassigned, data.unassigned, (d) => w.arrived(day(d)))}
      {leads(w.pendingAck, data.pendingAck, (d) => w.lapses(day(d)))}
      {leads(w.toSchedule, data.toSchedule, (d) => d, CalendarCheck)}
      {data.completions && (
        <Block
          title={w.completions}
          icon={Handshake}
          total={data.completions.total}
          items={data.completions.items.map((d) => ({
            href: `/deals/${d.id}`,
            title: d.refNo,
            text: words.deals.openOne,
          }))}
        />
      )}
      {(roles.includes('sales') || roles.includes('coordinator')) && <TodayViewings />}
      {leads(w.open, data.open, (d) => w.followUp(day(d)))}
      {roles.includes('finance') && (
        <>
          <Lines tab="approval" title={w.toApprove} />
          <Lines tab="collection" title={w.toCollect} />
        </>
      )}
      {data.myProperties && (
        <Block
          title={w.myProperties}
          icon={Building2}
          total={data.myProperties.total}
          items={data.myProperties.items.map((p) => ({
            href: `/properties/${p.id}`,
            title: p.refNo,
            text: [
              (words.properties.states as Record<string, string>)[p.state],
              ...p.consent.map(
                (c) =>
                  `${(words.properties.operations as Record<string, string>)[c.operation]}: ${(words.consent.states as Record<string, string>)[c.state]}`,
              ),
            ].join(words.join),
          }))}
        />
      )}
      {(roles.includes('sales_manager') || roles.includes('executive')) && <Numbers />}
      {data.map && <RequestsMap requests={data.map} />}
    </>
  );
}

function TodayViewings() {
  const words = useWords();
  const lang = useLang();
  const { data } = useQuery({
    queryKey: ['viewings', 'today'],
    queryFn: () => api('GET', `/viewings?from=${cairoDay()}&days=1`, viewingsWeek),
  });
  if (!data) return null;
  const today = data.viewings.filter((v) => v.state === 'scheduled');
  return (
    <Block
      title={words.home.todayViewings}
      icon={CalendarCheck}
      total={today.length}
      items={today.slice(0, 5).map((v) => ({
        href: `/inbox/${v.leadId}`,
        title: v.name,
        text: [formatDate(v.startsAt, lang, 'clock'), v.property].join(words.join),
      }))}
    />
  );
}

function Lines({ tab, title }: { tab: 'approval' | 'collection'; title: string }) {
  const { deals } = useWords();
  const { data } = useQuery({
    queryKey: ['commissions', `tab=${tab}&page=1`],
    queryFn: () => api('GET', `/commission-lines?tab=${tab}&page=1`, commissionPage),
  });
  if (!data) return null;
  return (
    <Block
      title={title}
      icon={Banknote}
      total={data.total}
      items={data.lines.slice(0, 5).map((l) => ({
        href: `/deals/${l.dealId}`,
        title: deals.capacities[l.capacity],
        text: `${l.refNo} · ${l.dealRef}`,
      }))}
    />
  );
}

/** The four weekly numbers and the money. The rest is on the sales page. */
function Numbers() {
  const { home: words, sales } = useWords();
  const to = cairoDay();
  const from = daysBefore(to, 6);
  const { data } = useQuery({
    queryKey: ['sales', from, to],
    queryFn: () => api('GET', `/reports/sales?from=${from}&to=${to}`, salesReport),
  });
  if (!data) return null;
  return (
    <Panel
      title={words.weekNumbers}
      aside={
        <Link className="font-medium text-accent-text underline" href="/sales?period=week">
          {sales.title}
        </Link>
      }
      flush
    >
      <Figures
        framed={false}
        label={words.weekNumbers}
        items={(['verified', 'qualified', 'viewings', 'deals'] as const).map((key) => ({
          label: sales[key],
          value: data.totals[key],
        }))}
      />
      {data.money && (
        <Figures
          framed={false}
          label={sales.money}
          items={[
            { label: sales.expected, value: <Money piastres={data.money.expectedNet} /> },
            { label: sales.uncollected, value: <Money piastres={data.money.uncollectedGross} /> },
            { label: sales.collected, value: <Money piastres={data.money.collectedGross} /> },
          ]}
        />
      )}
    </Panel>
  );
}

const RINGS = [
  { id: 'new', stages: ['new', 'contacted'] },
  { id: 'qualified', stages: ['qualified'] },
  { id: 'viewing_set', stages: ['viewing_set', 'viewed'] },
  { id: 'negotiating', stages: ['negotiating'] },
  { id: 'deal', stages: ['deal'] },
] as const satisfies { id: string; stages: readonly (typeof LEAD_STAGES)[number][] }[];

function RequestsMap({ requests }: { requests: NonNullable<Home['map']> }) {
  const words = useWords();
  const areaName = useAreaName();
  const areas = useAreas();
  return (
    <Panel title={words.home.map}>
      <div className="rounded-panel bg-frame p-4 text-on-frame">
        <RequestMap
          summary={words.home.mapSummary(requests.length)}
          areas={areas.map((a) => ({ id: a.code, label: areaName(a) }))}
          marks={words.home.marks}
          rings={RINGS.map((ring) => ({
            id: ring.id,
            label: words.inbox.stages[ring.id],
            requests: requests.filter((r) => (ring.stages as readonly string[]).includes(r.stage)),
          }))}
        />
      </div>
    </Panel>
  );
}
