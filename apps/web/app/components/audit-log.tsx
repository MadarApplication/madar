'use client';
import {
  AUDIT_RECORDS,
  AUDIT_RESULTS,
  type AuditEntry,
  type AuditPage,
  auditPage,
  type DocumentKind,
  staffList,
} from '@madar/contracts';
import {
  Button,
  ChoiceChip,
  ClearFilters,
  type Column,
  DataTable,
  DateText,
  EmptyState,
  ErrorState,
  FileSize,
  KeyValues,
  Ltr,
  Money,
  Notice,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  SidePanel,
  StatusTag,
  Toolbar,
  WithPanel,
} from '@madar/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { History, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAreaName, useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { startOfCairoDay } from '../lib/cairo-day';
import { useAddress } from '../lib/list-address';
import { useMe } from './staff-shell';
import { useAreas, useRoleNames } from './staff-view';

/** How many days before today each period starts. */
const PERIODS = { today: 0, week: 6, month: 29 } as const;
type Period = keyof typeof PERIODS;
const PAGE_SIZE = 50;

/** Who did what, and what was refused (BR-37). Nothing on this page can change the log. */
export function AuditLog() {
  const words = useWords();
  if (!('audit.read' in useMe().permissions)) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={words.roles.executive} />
        </Panel>
      </PageBody>
    );
  }
  return <Log />;
}

/** The filters as the address holds them. Anyone can type an address, so each is checked. */
function readFilters(params: URLSearchParams) {
  const one = <T extends string>(name: string, offers: readonly T[]) =>
    offers.find((o) => o === params.get(name)) ?? null;
  const [, recordType, recordId] =
    /^([a-z_]+):([\w-]{1,64})$/.exec(params.get('record') ?? '') ?? [];
  const ofRecord = AUDIT_RECORDS.find((r) => r === recordType);
  return {
    period: one('period', Object.keys(PERIODS) as Period[]),
    staff: /^[0-9a-f-]{36}$/.exec(params.get('staff') ?? '')?.[0] ?? null,
    type: one('type', AUDIT_RECORDS),
    result: one('result', AUDIT_RESULTS),
    record: ofRecord && recordId ? { type: ofRecord, id: recordId } : null,
  };
}

function read(filters: ReturnType<typeof readFilters>, before: number | null): Promise<AuditPage> {
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  const add = (name: string, value: string | null | undefined) => value && query.set(name, value);
  add('before', before === null ? null : String(before));
  add('since', filters.period && startOfCairoDay(PERIODS[filters.period]).toISOString());
  add('staff', filters.staff);
  add('recordType', filters.record?.type ?? filters.type);
  add('recordId', filters.record?.id);
  add('result', filters.result);
  return api('GET', `/audit?${query}`, auditPage);
}

function Log() {
  const words = useWords();
  const text = words.audit;
  const failureText = useFailureText();
  const roleNames = useRoleNames();
  const [params, change] = useAddress();
  const filters = readFilters(params);
  const log = useInfiniteQuery({
    queryKey: ['audit', filters],
    queryFn: ({ pageParam }) => read(filters, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextBefore,
  });
  const entries = log.data?.pages.flatMap((page) => page.entries);
  const team = useQuery({ queryKey: ['staff'], queryFn: () => api('GET', '/staff', staffList) });

  const openId = Number(params.get('entry')) || null;
  const listed = entries?.find((e) => e.id === openId);
  // A shared address may name an entry that is further down than the first page.
  const single = useQuery({
    queryKey: ['audit', 'entry', openId],
    queryFn: () => api('GET', `/audit?before=${openId! + 1}&limit=1`, auditPage),
    enabled: openId !== null && entries !== undefined && !listed,
  });
  const selected = listed ?? single.data?.entries.find((e) => e.id === openId);

  const filtered = Object.values(filters).some((f) => f !== null);
  const clear = () => change({ period: null, staff: null, type: null, result: null, record: null });

  const columns: Column<AuditEntry>[] = [
    {
      key: 'event',
      header: text.event,
      cell: (e) => (
        <>
          <span className="block font-medium">
            {text.actions[e.action] ?? <Ltr>{e.action}</Ltr>}
          </span>
          {e.recordType && (
            <span className="block text-caption text-muted">
              <RecordName entry={e} />
            </span>
          )}
        </>
      ),
    },
    {
      key: 'who',
      header: text.who,
      cell: (e) => (
        <>
          <span className="block">
            <Actor entry={e} />
          </span>
          {e.actor && (
            <span className="block text-caption text-muted">{roleNames(e.actor.roles)}</span>
          )}
        </>
      ),
    },
    {
      key: 'when',
      header: text.when,
      cell: (e) => (
        <span className="tabular md:whitespace-nowrap">
          <DateText value={e.at} as="time" />
        </span>
      ),
    },
    {
      key: 'result',
      header: text.result,
      phone: 'side',
      cell: (e) => <Result entry={e} />,
    },
  ];

  return (
    <PageBody>
      <PageHeader title={text.title} description={text.about} />
      <div>
        <Toolbar>
          <ChoiceChip
            label={text.period}
            options={Object.entries(text.periods).map(([value, label]) => ({ value, label }))}
            value={filters.period}
            onChange={(period) => change({ period })}
          />
          <ChoiceChip
            label={text.person}
            options={(team.data?.staff ?? []).map((s) => ({ value: s.id, label: s.name }))}
            value={filters.staff}
            onChange={(staff) => change({ staff })}
          />
          {filters.record ? (
            <Button size="sm" onClick={() => change({ record: null })}>
              {text.oneRecord}:{' '}
              {entries?.[0]?.recordName ?? words.audit.records[filters.record.type]}
              <X aria-hidden />
            </Button>
          ) : (
            <ChoiceChip
              label={text.recordType}
              options={AUDIT_RECORDS.map((value) => ({
                value,
                label: text.records[value] ?? value,
              }))}
              value={filters.type}
              onChange={(type) => change({ type })}
            />
          )}
          <ChoiceChip
            label={text.result}
            options={AUDIT_RESULTS.map((value) => ({ value, label: text.results[value] }))}
            value={filters.result}
            onChange={(result) => change({ result })}
          />
          {filtered && <ClearFilters onClear={clear} />}
        </Toolbar>
        <WithPanel
          panel={
            <Details
              entry={selected}
              onClose={() => change({ entry: null })}
              onSameRecord={(record) => change({ record, type: null, entry: null })}
            />
          }
        >
          <Panel flush>
            {single.error && <Trouble error={single.error} onRetry={() => void single.refetch()} />}
            {log.error instanceof ApiFailure && !entries ? (
              <ErrorState
                message={failureText(log.error)}
                requestId={log.error.requestId}
                onRetry={() => void log.refetch()}
              />
            ) : (
              <DataTable
                caption={text.list}
                columns={columns}
                rows={entries}
                rowKey={(e) => String(e.id)}
                open={{
                  verb: text.open,
                  onOpen: (e) => change({ entry: String(e.id) }),
                  current: selected ? String(selected.id) : null,
                }}
                older={{
                  hasMore: log.hasNextPage,
                  loading: log.isFetchingNextPage,
                  onMore: () => void log.fetchNextPage(),
                }}
                empty={
                  <EmptyState title={text.noMatch} action={<ClearFilters onClear={clear} />}>
                    {text.noMatchHint}
                  </EmptyState>
                }
              />
            )}
            {/* Without this the log would look as if it ended here. */}
            {log.isFetchNextPageError && log.error && (
              <Trouble error={log.error} onRetry={() => void log.fetchNextPage()} />
            )}
          </Panel>
        </WithPanel>
      </div>
    </PageBody>
  );
}

/** Something is missing from what is already on the screen. */
function Trouble({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const failureText = useFailureText();
  const { audit } = useWords();
  return (
    <div className="p-3.5">
      <Notice tone="danger" title={failureText(error)}>
        <Button size="sm" className="mt-2" onClick={onRetry}>
          {audit.retry}
        </Button>
      </Notice>
    </div>
  );
}

function Actor({ entry }: { entry: AuditEntry }) {
  const { audit } = useWords();
  return entry.actor ? (entry.actor.name ?? audit.unknownPerson) : audit.system;
}

/** What kind of record, and which one: "Staff member: Mona". */
function RecordName({ entry }: { entry: AuditEntry }) {
  const { audit } = useWords();
  const { recordType, recordName, recordId } = entry;
  if (!recordType) return null;
  const kind = audit.records[recordType] ?? recordType;
  const name = recordName ?? recordId;
  if (!name) return kind;
  return (
    <>
      {kind}: <bdi>{name}</bdi>
    </>
  );
}

function Result({ entry }: { entry: AuditEntry }) {
  const { audit } = useWords();
  // A scan that finds something has worked, but "done" in green would hide what it found.
  const { verdict } = entry.detail;
  if (verdict === 'infected' || verdict === 'locked') {
    return (
      <StatusTag tone={verdict === 'infected' ? 'danger' : 'warning'}>
        {audit.verdicts[verdict]}
      </StatusTag>
    );
  }
  return (
    <StatusTag tone={entry.result === 'ok' ? 'success' : 'danger'}>
      {audit.results[entry.result]}
    </StatusTag>
  );
}

function Details({
  entry,
  onClose,
  onSameRecord,
}: {
  entry: AuditEntry | undefined;
  onClose: () => void;
  onSameRecord: (record: string) => void;
}) {
  const { audit: text } = useWords();
  const roleNames = useRoleNames();
  const detailOf = useDetail();
  if (!entry) return null;
  const { code, ...detail } = entry.detail;
  const reason = typeof code === 'string' ? (text.reasons[code] ?? <Ltr>{code}</Ltr>) : null;
  const details = Object.entries(detail).flatMap(([key, value]) => {
    const shown = detailOf(key, value);
    return shown === null ? [] : [{ label: text.details[key] ?? key, value: shown }];
  });
  const canFilter = AUDIT_RECORDS.some((r) => r === entry.recordType) && entry.recordId !== null;
  return (
    <SidePanel
      open
      id={String(entry.id)}
      title={text.actions[entry.action] ?? entry.action}
      subtitle={<DateText value={entry.at} as="time" />}
      onClose={onClose}
      returnTo={() => document.querySelector<HTMLElement>(`[data-row="${entry.id}"]`)}
    >
      <KeyValues
        items={[
          { label: text.result, value: <Result entry={entry} /> },
          ...(reason ? [{ label: text.reason, value: reason }] : []),
          { label: text.who, value: <Actor entry={entry} /> },
          ...(entry.actor && entry.actor.roles.length > 0
            ? [{ label: text.rolesThen, value: roleNames(entry.actor.roles) }]
            : []),
          ...(entry.recordType
            ? [{ label: text.record, value: <RecordName entry={entry} /> }]
            : []),
          ...details,
          { label: text.entry, value: <Ltr>{entry.id}</Ltr> },
        ]}
      />
      {canFilter && (
        <Button
          size="sm"
          className="self-start"
          onClick={() => onSameRecord(`${entry.recordType}:${entry.recordId}`)}
        >
          <History aria-hidden />
          {text.sameRecord}
        </Button>
      )}
    </SidePanel>
  );
}

/** One recorded value, in words. Null when it says that nothing happened. */
function useDetail() {
  const { audit, documents, properties, join } = useWords();
  const roleNames = useRoleNames();
  const areaName = useAreaName();
  const areas = useAreas();
  return (key: string, value: unknown): ReactNode => {
    if (key === 'approved') return value ? audit.yes : audit.no;
    if (value === false || value === null || (Array.isArray(value) && value.length === 0)) {
      return null;
    }
    if (value === true) return audit.yes;
    if (Array.isArray(value)) {
      const codes = value.map(String);
      if (key.startsWith('roles')) return roleNames(codes);
      if (key === 'fields') return codes.map((c) => audit.fieldNames[c] ?? c).join(join);
      return codes
        .map((code) => areaName(areas.find((a) => a.code === code) ?? { code, nameAr: code }))
        .join(join);
    }
    if (key === 'size' && typeof value === 'number') return <FileSize bytes={value} />;
    if (typeof value === 'number' && ['price', 'from', 'to'].includes(key)) {
      return <Money piastres={String(value)} />;
    }
    const plain = typeof value === 'string' ? value : JSON.stringify(value);
    if (key === 'kind') return documents.kinds[plain as DocumentKind] ?? plain;
    if (key === 'verdict') return audit.verdicts[plain] ?? plain;
    if (key === 'reason') return plain;
    const words: Record<string, string> = {
      ...properties.sources,
      ...properties.states,
      ...properties.operations,
      ...audit.answers,
      approve: properties.approveDo,
      return: properties.sendBackDo,
    };
    if (words[plain]) return words[plain];
    return <Ltr className="font-normal break-all">{plain}</Ltr>;
  };
}
