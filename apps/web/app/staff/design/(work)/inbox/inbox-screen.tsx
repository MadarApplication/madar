'use client';
import {
  Avatar,
  Board,
  Button,
  ClearFilters,
  type Column,
  ColumnsMenu,
  DataTable,
  EmptyState,
  FilterChip,
  IconButton,
  Ltr,
  Menu,
  MenuItem,
  MenuSeparator,
  PageBody,
  PageHeader,
  Panel,
  SearchField,
  Segmented,
  SidePanel,
  SortMenu,
  StatusTag,
  Toolbar,
  useLang,
  WithPanel,
} from '@madar/ui';
import {
  ArrowRightLeft,
  CircleSlash,
  Ellipsis,
  PhoneCall,
  Plus,
  ShieldCheck,
  UserRoundCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { readList, sortAndPage, sortParam, useAddress } from '../../../../lib/list-address';
import { DesignFrame } from '../../design-frame';
import { demoMe, MANAGER, SALES } from '../../work/cast';
import { type OpenStage, SOURCES, STAGES, type WorkRequest } from '../../work/model';
import { AREA_KEYS, inboxCount, useNames } from '../../work/names';
import { Due, moveCommand, needText, Price, RequestRecord } from '../../work/request-parts';
import { isLate, isOpen, nextStage, whyNotMove } from '../../work/rules';
import { useWork } from '../../work/store';
import { daysFromToday } from '../../work/time';
import { type Command, CommandWindows, plannedFor } from '../../work/windows';

const ME = 'hoda';
const PAGE_SIZE = 12;
const PEOPLE = [...new Set([...SALES.ramadan, ...SALES.fifth, ...SALES.nasr, MANAGER])];
const BESIDE_RECORD = ['name', 'who', 'stage', 'followUp'];
const FILTERS = {
  area: AREA_KEYS,
  who: ['nobody', ...PEOPLE],
  source: SOURCES,
  due: ['late', 'today', 'later'],
  ack: ['pending', 'complete', 'none'],
  stage: [...STAGES, 'won', 'lost'],
};

export function InboxScreen() {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const [params, change] = useAddress();
  const [command, setCommand] = useState<Command | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);

  const table = params.get('view') === 'table';
  const list = readList(params, {
    sorts: ['followUp', 'name', 'contact', 'stage'],
    filters: FILTERS,
  });
  const openRef = params.get('request');
  const open = work.requests.find((r) => r.ref === openRef);

  // The panel takes room from the board, and the open card may end up past its edge.
  useEffect(() => {
    if (!openRef) return;
    document
      .querySelector('article[data-current]')
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [openRef]);

  const dueOf = (r: WorkRequest) => {
    if (!r.followUpAt) return 'later';
    const days = daysFromToday(r.followUpAt);
    return days < 0 ? 'late' : days === 0 ? 'today' : 'later';
  };
  const words = list.search.trim().toLowerCase();
  const matches = (r: WorkRequest) => {
    const f = list.filters;
    const has = (name: string, value: string) => !f[name]?.length || f[name].includes(value);
    return (
      has('area', r.area) &&
      has('who', r.assignee ?? 'nobody') &&
      has('source', r.source) &&
      has('due', dueOf(r)) &&
      has('ack', r.ack) &&
      (!words ||
        [...r.activity, ...r.client, r.ref, r.phone].some((t) => t.toLowerCase().includes(words)))
    );
  };
  const matching = work.requests.filter(matches);
  // The closed ones show in the table only, and only when asked for.
  const stages = list.filters.stage ?? [];
  const rows = matching.filter((r) => (stages.length ? stages.includes(r.stage) : isOpen(r)));
  const shown = sortAndPage(
    rows,
    list,
    (r, key) => {
      if (key === 'name') return n.p(r.activity);
      if (key === 'stage') return FILTERS.stage.indexOf(r.stage);
      if (key === 'contact') return Date.parse(r.lastContactAt ?? r.createdAt);
      return r.followUpAt ? Date.parse(r.followUpAt) : Number.MAX_SAFE_INTEGER;
    },
    PAGE_SIZE,
    lang,
  );
  const filtered = words !== '' || Object.values(list.filters).some((v) => v.length > 0);
  const clear = () =>
    change({ q: null, ...Object.fromEntries(Object.keys(FILTERS).map((k) => [k, null])) });
  const chip = (name: keyof typeof FILTERS, label: string, options: [string, string][]) => (
    <FilterChip
      label={label}
      options={options.map(([value, text]) => ({ value, label: text }))}
      value={list.filters[name] ?? []}
      onChange={(value) => change({ [name]: value })}
    />
  );

  const columns: Column<WorkRequest>[] = [
    {
      key: 'name',
      header: n.say('الطلب', 'Request'),
      sortable: true,
      cell: (r) => (
        <>
          <span className="block font-medium">{n.p(r.activity)}</span>
          <Ltr className="text-caption whitespace-nowrap text-muted">{r.ref}</Ltr>
        </>
      ),
    },
    {
      key: 'source',
      header: n.say('المصدر', 'Source'),
      phone: 'hidden',
      cell: (r) => n.source(r.source),
    },
    {
      key: 'need',
      header: n.say('المطلوب', 'Needs'),
      cell: (r) => (
        <>
          <span className="block">{`${n.type(r.type)}${n.join}${n.size(r.size)}`}</span>
          <span className="block text-caption text-muted">{n.area(r.area)}</span>
        </>
      ),
    },
    {
      key: 'who',
      header: n.say('المسؤول', 'In charge'),
      cell: (r) =>
        r.assignee ? (
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Avatar name={n.person(r.assignee)} small />
            {n.first(r.assignee)}
          </span>
        ) : (
          <span className="text-muted">{n.say('من غير مسؤول', 'Unassigned')}</span>
        ),
    },
    {
      key: 'stage',
      header: n.say('المرحلة', 'Stage'),
      sortable: true,
      phone: 'side',
      cell: (r) => <StageTag request={r} />,
    },
    {
      key: 'contact',
      header: n.say('آخر تواصل', 'Last contact'),
      sortable: true,
      cell: (r) => (
        <span className="whitespace-nowrap text-muted">
          {r.lastContactAt ? n.ago(r.lastContactAt) : '—'}
        </span>
      ),
    },
    {
      key: 'followUp',
      header: n.say('المتابعة', 'Follow-up'),
      sortable: true,
      cell: (r) => (
        <span className="whitespace-nowrap">
          <Due request={r} words={n} />
        </span>
      ),
    },
  ];
  // The open record shows the rest, and the table keeps what is needed to choose the next one.
  const visible = columns.filter(
    (c) => !hidden.includes(c.key) && (!open || BESIDE_RECORD.includes(c.key)),
  );
  const openCount = work.requests.filter(isOpen).length;
  const unassigned = work.requests.filter((r) => isOpen(r) && !r.assignee).length;

  const drop = (r: WorkRequest) => {
    const next = moveCommand(r, plannedFor(work.viewings, r.ref)?.ref);
    if (next) setCommand(next);
  };
  return (
    <DesignFrame
      title={n.say('صندوق الوارد', 'Inbox')}
      current="/design/inbox"
      me={demoMe(ME, lang === 'en')}
      counts={{ inbox: inboxCount(n, work.requests) }}
    >
      <PageBody wide className={table ? '' : 'md:pb-4'}>
        <PageHeader
          title={n.say('صندوق الوارد', 'Inbox')}
          description={n.say(
            `${openCount} طلب مفتوح من كل المصادر، و${unassigned} لسه من غير مسؤول.`,
            `${openCount} open requests from every source, ${unassigned} without a person in charge.`,
          )}
          actions={
            <Button variant="primary" onClick={() => setCommand({ kind: 'new' })}>
              <Plus aria-hidden />
              {n.say('طلب جديد', 'New request')}
            </Button>
          }
        />
        <Toolbar
          end={
            <>
              {table && (
                <>
                  <SortMenu
                    columns={visible}
                    sort={list.sort}
                    onSort={(sort) => change({ sort: sortParam(sort) })}
                  />
                  <ColumnsMenu columns={columns} hidden={hidden} onChange={setHidden} />
                </>
              )}
              <Segmented
                label={n.say('طريقة العرض', 'View')}
                value={table ? 'table' : 'board'}
                options={[
                  { value: 'board', label: n.say('مراحل', 'Stages') },
                  { value: 'table', label: n.say('جدول', 'Table') },
                ]}
                onChange={(view) => {
                  setChosen([]);
                  change({ view: view === 'table' ? 'table' : null, stage: null });
                }}
              />
            </>
          }
        >
          <SearchField
            label={n.say('دوّر بالنشاط أو الاسم أو الرقم', 'Activity, name or number')}
            value={list.search}
            onChange={(q) => change({ q })}
          />
          {chip(
            'area',
            n.say('المنطقة', 'Area'),
            AREA_KEYS.map((a) => [a, n.area(a)]),
          )}
          {chip('who', n.say('المسؤول', 'In charge'), [
            ['nobody', n.say('من غير مسؤول', 'Unassigned')],
            ...PEOPLE.map((k): [string, string] => [k, n.person(k)]),
          ])}
          {chip('due', n.say('المتابعة', 'Follow-up'), [
            ['late', n.say('متأخرة', 'Late')],
            ['today', n.say('النهارده', 'Today')],
            ['later', n.say('بعد كده', 'Later')],
          ])}
          {chip('ack', n.say('الإقرار', 'ACK'), [
            ['pending', n.ack('pending').label],
            ['complete', n.ack('complete').label],
            ['none', n.ack('none').label],
          ])}
          {table &&
            chip(
              'source',
              n.say('المصدر', 'Source'),
              SOURCES.map((s) => [s, n.source(s)]),
            )}
          {table &&
            chip(
              'stage',
              n.say('المرحلة', 'Stage'),
              ([...STAGES, 'won', 'lost'] as const).map((s) => [s, n.stage(s)]),
            )}
          {filtered && <ClearFilters onClear={clear} />}
        </Toolbar>
        <WithPanel
          panel={
            <SidePanel
              open={open !== undefined}
              id={open?.ref ?? ''}
              title={open ? n.p(open.activity) : ''}
              subtitle={<Ltr>{open?.ref}</Ltr>}
              onClose={() => change({ request: null })}
            >
              {open && <RequestRecord request={open} onCommand={setCommand} />}
            </SidePanel>
          }
        >
          {table ? (
            <Panel flush>
              <DataTable
                caption={n.say('الطلبات', 'Requests')}
                columns={visible}
                rows={shown.rows}
                rowKey={(r) => r.ref}
                sort={list.sort}
                onSort={(sort) => change({ sort: sortParam(sort) })}
                paging={{
                  page: shown.page,
                  pageSize: PAGE_SIZE,
                  total: rows.length,
                  onPage: (page) => change({ page: page > 1 ? String(page) : null }),
                }}
                open={{
                  verb: n.say('افتح طلب', 'Open the request of'),
                  onOpen: (r) => change({ request: r.ref }),
                  current: openRef,
                }}
                selection={{
                  ids: chosen,
                  onChange: setChosen,
                  name: (r) => n.p(r.activity),
                  actions: (
                    <Button
                      size="sm"
                      onClick={() => {
                        setCommand({ kind: 'assign', requests: chosen });
                      }}
                    >
                      {n.say('سلّمهم لمسؤول', 'Hand over')}
                    </Button>
                  ),
                }}
                empty={<Nothing onClear={clear} />}
              />
            </Panel>
          ) : matching.some(isOpen) ? (
            <Board
              label={n.say('الطلبات حسب المرحلة', 'Requests by stage')}
              stagesLabel={n.say('المرحلة', 'Stage')}
              empty={n.say('مفيش طلبات هنا', 'No requests here')}
              cardKey={(r) => r.ref}
              lanes={STAGES.map((s) => ({
                id: s,
                title: n.stage(s),
                cards: matching.filter((r) => r.stage === s).sort(byUrgency),
              }))}
              renderCard={(r) => (
                <RequestCard
                  request={r}
                  current={r.ref === openRef}
                  onOpen={() => change({ request: r.ref })}
                  onCommand={setCommand}
                />
              )}
              drag={{
                blockedBecause: (r, lane) => {
                  const block = whyNotMove(r, lane as OpenStage);
                  return block && n.whyBlocked(block);
                },
                onDrop: drop,
              }}
            />
          ) : (
            <Panel>
              <Nothing onClear={clear} />
            </Panel>
          )}
        </WithPanel>
      </PageBody>
      <CommandWindows command={command} onClose={() => setCommand(null)} me={ME} />
    </DesignFrame>
  );
}

/** Late first, then those that nobody has, then by the date of the follow-up. */
function byUrgency(a: WorkRequest, b: WorkRequest) {
  const rank = (r: WorkRequest) => (isLate(r) ? 0 : r.assignee ? 2 : 1);
  return rank(a) - rank(b) || (a.followUpAt ?? '9').localeCompare(b.followUpAt ?? '9');
}

function StageTag({ request }: { request: WorkRequest }) {
  const n = useNames();
  const tone = request.stage === 'won' ? 'success' : isOpen(request) ? 'info' : 'neutral';
  return <StatusTag tone={tone}>{n.stage(request.stage)}</StatusTag>;
}

function Nothing({ onClear }: { onClear: () => void }) {
  const { say } = useNames();
  return (
    <EmptyState
      title={say('مفيش طلب بالمواصفات دي', 'No request matches')}
      action={<ClearFilters onClear={onClear} />}
    >
      {say('جرّب كلمة أقصر أو شيل فلتر.', 'Try a shorter word or remove a filter.')}
    </EmptyState>
  );
}

function RequestCard({
  request: r,
  current,
  onOpen,
  onCommand,
}: {
  request: WorkRequest;
  current: boolean;
  onOpen: () => void;
  onCommand: (command: Command) => void;
}) {
  const n = useNames();
  const { work } = useWork();
  const next = nextStage(r.stage);
  const block = next && whyNotMove(r, next);
  const move = moveCommand(r, plannedFor(work.viewings, r.ref)?.ref);
  const ack = n.ack(r.ack);
  return (
    <article
      data-current={current || undefined}
      className="relative rounded-panel border border-line bg-surface px-3 pt-2 pb-2.5 transition-colors hover:border-control data-current:border-accent data-current:bg-selected"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 pt-1 font-medium">
          <button
            type="button"
            onClick={onOpen}
            // It covers the whole card, under the menu button.
            className="text-start outline-none after:absolute after:inset-0 after:rounded-panel focus-visible:after:outline-2 focus-visible:after:outline-focus"
          >
            {n.p(r.activity)}
          </button>
        </h3>
        <Menu
          align="end"
          trigger={
            <IconButton
              label={n.say(`إجراءات ${n.p(r.activity)}`, `Actions for ${n.p(r.activity)}`)}
              data-return={r.ref}
              className="relative z-1 -me-1.5 md:size-8"
            >
              <Ellipsis aria-hidden />
            </IconButton>
          }
        >
          {next && (
            <MenuItem
              icon={ArrowRightLeft}
              {...(block && { disabledBecause: n.whyBlocked(block) })}
              onSelect={() => move && onCommand(move)}
            >
              {n.say(`انقله لـ«${n.stage(next)}»`, `Move to “${n.stage(next)}”`)}
            </MenuItem>
          )}
          <MenuItem
            icon={PhoneCall}
            onSelect={() => onCommand({ kind: 'activity', request: r.ref })}
          >
            {n.say('سجّل مكالمة أو ملاحظة', 'Log a call or a note')}
          </MenuItem>
          {r.ack === 'pending' && (
            <MenuItem
              icon={ShieldCheck}
              onSelect={() => onCommand({ kind: 'ack', request: r.ref })}
            >
              {n.say('استكمل الإقرار', 'Complete the acknowledgment')}
            </MenuItem>
          )}
          <MenuItem
            icon={UserRoundCheck}
            onSelect={() => onCommand({ kind: 'assign', requests: [r.ref] })}
          >
            {r.assignee
              ? n.say('سلّمه لحد تاني', 'Hand it to someone else')
              : n.say('سلّمه لمسؤول', 'Give it a person in charge')}
          </MenuItem>
          {r.stage !== 'deal' && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={CircleSlash}
                danger
                onSelect={() => onCommand({ kind: 'close', request: r.ref })}
              >
                {n.say('اقفله من غير صفقة', 'Close it without a deal')}
              </MenuItem>
            </>
          )}
        </Menu>
      </div>
      <p className="text-caption text-muted">{needText(n, r)}</p>
      <p className="pt-0.5">
        <span className="text-caption text-muted">{n.wants(r.op)} </span>
        <Price piastres={r.budget} monthly={r.op === 'rent'} />
      </p>
      {r.ack !== 'none' && (
        <p className="pt-1.5">
          <StatusTag tone={ack.tone}>{ack.label}</StatusTag>
        </p>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2 text-caption">
        {r.assignee ? (
          <span className="flex items-center gap-1.5">
            <Avatar name={n.person(r.assignee)} small />
            {n.first(r.assignee)}
          </span>
        ) : (
          <span className="text-muted">{n.say('من غير مسؤول', 'Unassigned')}</span>
        )}
        <Due request={r} words={n} />
      </div>
    </article>
  );
}
