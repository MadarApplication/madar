'use client';
import {
  Avatar,
  ClearFilters,
  type Column,
  DataTable,
  EmptyState,
  EvidenceRing,
  FilterChip,
  Ltr,
  PageBody,
  PageHeader,
  Panel,
  SearchField,
  SortMenu,
  StatusTag,
  Toolbar,
  useLang,
} from '@madar/ui';
import Link from 'next/link';
import { readList, sortAndPage, sortParam, useAddress } from '../../../../lib/list-address';
import { DesignFrame } from '../../design-frame';
import { demoMe, MANAGER, SALES } from '../../work/cast';
import { useDealNames } from '../../work/deal-parts';
import type { Deal, DealStage } from '../../work/model';
import { AREA_KEYS, inboxCount, useNames } from '../../work/names';
import { useDealLinks } from '../../work/proofs';
import { Price } from '../../work/request-parts';
import { dealValue, whyNotConfirm } from '../../work/rules';
import { useWork } from '../../work/store';

const ME = 'noha';
const PAGE_SIZE = 12;
const STAGE_KEYS: DealStage[] = [
  'documentation',
  'preliminary',
  'completed',
  'not_completed',
  'cancelled',
];
const PEOPLE = [...new Set([...SALES.ramadan, ...SALES.fifth, ...SALES.nasr, MANAGER])];
const FILTERS = { stage: STAGE_KEYS, area: AREA_KEYS, who: PEOPLE };

/** Deals are never dragged and never changed from the list: each step belongs to its page (D-34). */
export function DealsScreen() {
  const n = useNames();
  const lang = useLang();
  const names = useDealNames();
  const links = useDealLinks();
  const { work } = useWork();
  const [params, change] = useAddress();
  const list = readList(params, { sorts: ['stage', 'name', 'value'], filters: FILTERS });
  const words = list.search.trim().toLowerCase();
  const areaOf = (d: Deal) => work.properties.find((p) => p.ref === d.property)!.area;
  const matching = work.deals.filter((d) => {
    const has = (name: string, value: string) =>
      !list.filters[name]?.length || list.filters[name].includes(value);
    return (
      has('stage', d.stage) &&
      has('area', areaOf(d)) &&
      has('who', d.runBy) &&
      (!words || `${names.title(d)} ${d.ref}`.toLowerCase().includes(words))
    );
  });
  const shown = sortAndPage(
    matching,
    list,
    (d, key) => {
      if (key === 'value') return Number(dealValue(d));
      if (key === 'name') return names.title(d);
      // The newest first within a stage.
      return STAGE_KEYS.indexOf(d.stage) * 1e14 - Date.parse(d.startedAt);
    },
    PAGE_SIZE,
    lang,
  );
  const filtered = words !== '' || Object.values(list.filters).some((f) => f.length > 0);
  const clear = () => change({ q: null, stage: null, area: null, who: null });
  const running = work.deals.filter(
    (d) => d.stage === 'preliminary' || d.stage === 'documentation',
  ).length;
  const mine = work.deals.filter((d) => whyNotConfirm(d, ME) === null).length;

  const columns: Column<Deal>[] = [
    {
      key: 'name',
      header: n.say('الصفقة', 'Deal'),
      sortable: true,
      cell: (d) => (
        <>
          <span className="block font-medium">{names.title(d)}</span>
          <Ltr className="text-caption whitespace-nowrap text-muted">{d.ref}</Ltr>
        </>
      ),
    },
    {
      key: 'stage',
      header: n.say('المرحلة', 'Stage'),
      sortable: true,
      phone: 'side',
      cell: (d) => {
        const { tone, label } = n.dealStage(d.stage);
        return <StatusTag tone={tone}>{label}</StatusTag>;
      },
    },
    {
      key: 'proofs',
      header: n.say('الإثباتات', 'Proofs'),
      cell: (d) => (
        <EvidenceRing
          links={links(
            d,
            work.requests.find((r) => r.ref === d.request)!,
            work.viewings,
          )}
        />
      ),
    },
    {
      key: 'waits',
      header: n.say('مستنية إيه', 'Waits for'),
      cell: (d) => {
        const wait = names.waitsFor(d);
        if (!wait) return <span className="text-muted">—</span>;
        return (
          <>
            <span className="block">{wait.what}</span>
            <span className="block text-caption text-muted">{wait.who}</span>
          </>
        );
      },
      hideOnPhone: (d) => names.waitsFor(d) === null,
    },
    {
      key: 'who',
      header: n.say('مسؤول الصفقة', 'Deal owner'),
      cell: (d) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <Avatar name={n.person(d.runBy)} small />
          {n.first(d.runBy)}
        </span>
      ),
    },
    {
      key: 'value',
      header: n.say('القيمة', 'Value'),
      sortable: true,
      numeric: true,
      cell: (d) => (
        <span className="font-medium">
          <Price piastres={dealValue(d)} monthly={d.op === 'rent'} />
        </span>
      ),
    },
  ];

  return (
    <DesignFrame
      title={n.say('الصفقات', 'Deals')}
      current="/design/deals"
      me={demoMe(ME, lang === 'en')}
      counts={{ inbox: inboxCount(n, work.requests) }}
    >
      <PageBody wide>
        <PageHeader
          title={n.say('الصفقات', 'Deals')}
          description={n.say(
            `${running} صفقات شغالة، منهم ${mine === 1 ? 'واحدة' : mine} تقدر تأكّد اكتمالها.`,
            `${running} running deals. ${mine === 1 ? 'One is' : `${mine} are`} ready for you to confirm.`,
          )}
        />
        <Toolbar
          end={
            <SortMenu
              columns={columns}
              sort={list.sort}
              onSort={(sort) => change({ sort: sortParam(sort) })}
            />
          }
        >
          <SearchField
            label={n.say('دوّر بالعقار أو رقم الصفقة', 'Property or deal number')}
            value={list.search}
            onChange={(q) => change({ q })}
          />
          <FilterChip
            label={n.say('المرحلة', 'Stage')}
            options={STAGE_KEYS.map((s) => ({ value: s, label: n.dealStage(s).label }))}
            value={list.filters.stage ?? []}
            onChange={(stage) => change({ stage })}
          />
          <FilterChip
            label={n.say('المنطقة', 'Area')}
            options={AREA_KEYS.map((a) => ({ value: a, label: n.area(a) }))}
            value={list.filters.area ?? []}
            onChange={(area) => change({ area })}
          />
          <FilterChip
            label={n.say('المسؤول', 'Deal owner')}
            options={PEOPLE.map((k) => ({ value: k, label: n.person(k) }))}
            value={list.filters.who ?? []}
            onChange={(who) => change({ who })}
          />
          {filtered && <ClearFilters onClear={clear} />}
        </Toolbar>
        <Panel flush>
          <DataTable
            caption={n.say('الصفقات', 'Deals')}
            columns={columns}
            rows={shown.rows}
            rowKey={(d) => d.ref}
            sort={list.sort}
            onSort={(sort) => change({ sort: sortParam(sort) })}
            paging={{
              page: shown.page,
              pageSize: PAGE_SIZE,
              total: matching.length,
              onPage: (page) => change({ page: page > 1 ? String(page) : null }),
            }}
            open={{
              verb: n.say('افتح', 'Open'),
              href: (d) => `/design/deals/${d.ref}`,
              as: Link,
            }}
            empty={
              <EmptyState
                title={n.say('مفيش صفقة بالمواصفات دي', 'No deal matches')}
                action={<ClearFilters onClear={clear} />}
              >
                {n.say('جرّب كلمة أقصر أو شيل فلتر.', 'Try a shorter word or remove a filter.')}
              </EmptyState>
            }
          />
        </Panel>
      </PageBody>
    </DesignFrame>
  );
}
