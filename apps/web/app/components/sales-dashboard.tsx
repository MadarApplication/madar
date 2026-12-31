'use client';
import {
  dealChanged,
  formatPounds,
  incentiveData,
  parsePiastres,
  readPounds,
  salesReport,
  type SalesReport,
} from '@madar/contracts';
import {
  Button,
  type Column,
  DataTable,
  EmptyState,
  ErrorState,
  Figures,
  KeyValues,
  Loading,
  Money,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  SelectField,
  Skeleton,
  TextField,
  Toolbar,
  useLang,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useAreaName, useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useAddress } from '../lib/list-address';
import { downloadCsv } from './csv';
import { Failure } from './form-parts';
import { useMe } from './staff-shell';

const cairoDay = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(at);
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The last twelve months of Cairo, newest first, as "2026-12". */
function months(today: string): string[] {
  const [year, month] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(year, month - 1 - i, 1)).toISOString().slice(0, 7),
  );
}

const share = (part: number, whole: number) =>
  whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`;

export function SalesDashboard() {
  const { sales: words, roles } = useWords();
  const lang = useLang();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const [params, change] = useAddress();
  const today = cairoDay(new Date());
  const all = months(today);
  const asked = params.get('period') ?? '';
  const period = asked === 'week' || all.includes(asked) ? asked : all[0]!;
  const month = period === 'week' ? null : `${period}-01`;
  const from = month ?? addDays(today, -6);
  const to = month ? addDays(addDays(month, 31).slice(0, 7) + '-01', -1) : today;
  const allowed = 'report.sales' in permissions;
  const { data, error, refetch } = useQuery({
    queryKey: ['sales', from, to],
    queryFn: () => api('GET', `/reports/sales?from=${from}&to=${to}`, salesReport),
    enabled: allowed,
  });
  const monthName = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  if (!allowed) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={roles.sales_manager} />
        </Panel>
      </PageBody>
    );
  }
  const canExport =
    permissions['report.sales'] === 'all' && permissions['commission.read'] === 'all';

  return (
    <PageBody wide>
      <PageHeader title={words.title} description={data?.mine ? words.introMine : words.intro} />
      <Toolbar>
        <SelectField
          label={words.period}
          value={period}
          onChange={(e) => change({ period: e.target.value === all[0] ? null : e.target.value })}
          options={[
            ...all.map((value) => ({
              value,
              label: monthName.format(new Date(`${value}-01T00:00:00Z`)),
            })),
            { value: 'week', label: words.lastWeek },
          ]}
        />
      </Toolbar>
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
          <Skeleton className="h-72" />
        </Loading>
      ) : (
        <div className="flex flex-col gap-4">
          <Figures
            label={words.title}
            items={(['verified', 'qualified', 'viewings', 'deals'] as const).map((key) => ({
              label: words[key],
              value: data.totals[key],
            }))}
          />
          {data.money && <MoneyFigures report={data} money={data.money} />}
          <Conversion report={data} />
          <People report={data} />
          <Areas report={data} />
          {data.adverts && month && <Adverts month={month} adverts={data.adverts} />}
          {canExport && <Export month={month} />}
        </div>
      )}
    </PageBody>
  );
}

function MoneyFigures({
  report,
  money,
}: {
  report: SalesReport;
  money: NonNullable<SalesReport['money']>;
}) {
  const { sales: words } = useWords();
  const perDeal = report.adverts?.costPerDeal;
  return (
    <div className="flex flex-col gap-1">
      <Figures
        label={words.money}
        items={[
          {
            label: words.expected,
            value: <Money piastres={money.expectedNet} />,
            note: words.expectedNote,
          },
          {
            label: words.uncollected,
            value: <Money piastres={money.uncollectedGross} />,
            note: words.uncollectedNote,
          },
          {
            label: words.collected,
            value: <Money piastres={money.collectedGross} />,
            note: words.collectedNote,
          },
          ...(report.adverts
            ? [{ label: words.costPerDeal, value: perDeal ? <Money piastres={perDeal} /> : '—' }]
            : []),
        ]}
      />
      {money.unpriced > 0 && <p className="text-caption">{words.unpriced(money.unpriced)}</p>}
      {money.reapproval > 0 && <p className="text-caption">{words.reapproval(money.reapproval)}</p>}
    </div>
  );
}

function Conversion({ report: r }: { report: SalesReport }) {
  const { sales: words } = useWords();
  const days = (n: number | null) => (n === null ? '—' : words.days(n));
  return (
    <Panel title={words.conversion}>
      <KeyValues
        columns={2}
        items={[
          { label: words.ratio, value: share(r.totals.deals, r.totals.requests) },
          { label: words.cohort, value: share(r.cohort.completed, r.cohort.requests) },
          { label: words.average, value: days(r.daysToClose.average) },
          { label: words.median, value: days(r.daysToClose.median) },
        ]}
      />
    </Panel>
  );
}

function People({ report }: { report: SalesReport }) {
  const { sales: words } = useWords();
  type Row = SalesReport['people'][number];
  const number = (
    key:
      | 'open'
      | 'overdue'
      | 'upcoming'
      | 'requests'
      | 'verified'
      | 'qualified'
      | 'viewings'
      | 'deals',
  ): Column<Row> => ({ key, header: words[key], numeric: true, cell: (p) => p[key] });
  const columns: Column<Row>[] = [
    { key: 'name', header: words.person, phone: 'lead', cell: (p) => p.name },
    number('open'),
    number('overdue'),
    number('upcoming'),
    number('requests'),
    number('verified'),
    number('qualified'),
    number('viewings'),
    number('deals'),
    { key: 'rate', header: words.rate, numeric: true, cell: (p) => share(p.deals, p.requests) },
  ];
  return (
    <Panel title={words.people} aside={words.peopleNote} flush>
      <DataTable
        caption={words.people}
        columns={columns}
        rows={report.people}
        rowKey={(p) => p.id}
        empty={<EmptyState title={words.nothing} />}
      />
    </Panel>
  );
}

function Areas({ report }: { report: SalesReport }) {
  const { sales: words } = useWords();
  const areaName = useAreaName();
  type Row = SalesReport['areas'][number];
  const number = (
    key: 'verified' | 'qualified' | 'viewings' | 'deals' | 'requests',
  ): Column<Row> => ({ key, header: words[key], numeric: true, cell: (a) => a[key] });
  return (
    <Panel title={words.areas} flush>
      <DataTable
        caption={words.areas}
        columns={[
          {
            key: 'area',
            header: words.area,
            phone: 'lead',
            cell: (a: Row) =>
              a.name ? areaName({ code: a.code ?? undefined, nameAr: a.name }) : words.noArea,
          },
          number('requests'),
          number('verified'),
          number('qualified'),
          number('viewings'),
          number('deals'),
        ]}
        rows={report.areas}
        rowKey={(a) => a.id ?? 'none'}
        empty={<EmptyState title={words.nothing} />}
      />
    </Panel>
  );
}

function Adverts({
  month,
  adverts,
}: {
  month: string;
  adverts: NonNullable<SalesReport['adverts']>;
}) {
  const { sales: words } = useWords();
  const areaName = useAreaName();
  const client = useQueryClient();
  const toast = useToast();
  const [area, setArea] = useState(adverts.areas[0]?.id ?? '');
  const send = useMutation({
    mutationFn: (body: unknown) => api('PUT', '/reports/ad-spend', dealChanged, body),
    onSettled: () => client.invalidateQueries({ queryKey: ['sales'] }),
    onSuccess: () => toast(words.saved),
  });
  const name = (a: { code: string; name: string }) => areaName({ code: a.code, nameAr: a.name });
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const amount = readPounds(new FormData(e.currentTarget).get('amount') as string) ?? '';
    send.mutate({ month, areaId: area, amount });
  };
  const current = adverts.areas.find((a) => a.id === area)?.amount;
  return (
    <Panel title={words.adverts}>
      <KeyValues
        columns={2}
        items={adverts.areas.map((a) => ({
          label: name(a),
          value: a.amount === null ? words.notEntered : <Money piastres={a.amount} />,
        }))}
      />
      {adverts.canWrite && (
        <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
          <SelectField
            label={words.area}
            value={area}
            onChange={(e) => setArea(e.target.value)}
            options={adverts.areas.map((a) => ({ value: a.id, label: name(a) }))}
          />
          <TextField
            key={`${month}:${area}`}
            label={words.amount}
            name="amount"
            inputMode="decimal"
            required
            defaultValue={current ? formatPounds(parsePiastres(current)) : ''}
          />
          <Button type="submit" loading={send.isPending}>
            {words.save}
          </Button>
          <Failure error={send.error} />
        </form>
      )}
    </Panel>
  );
}

/** D-12: facts for finance, as files. Each download is written to the audit log. */
function Export({ month }: { month: string | null }) {
  const { sales: words, commission, deals, properties } = useWords();
  const pounds = (piastres: string | null) =>
    piastres === null ? '' : formatPounds(parsePiastres(piastres)).replaceAll(',', '');
  const send = useMutation({
    mutationFn: async (file: 'money' | 'published') => {
      const data = await api('GET', `/reports/incentive-data?month=${month}`, incentiveData);
      const head = (keys: (keyof typeof words.csv)[]) => keys.map((k) => words.csv[k]);
      const source = (s: string) => (properties.sources as Record<string, string>)[s] ?? s;
      const rows =
        file === 'money'
          ? [
              head([
                'paidOn',
                'recordedOn',
                'receiptNo',
                'kind',
                'amount',
                'lineNo',
                'dealNo',
                'capacity',
                'lineNet',
                'lineVat',
                'lineGross',
                'source',
                'sourceStaff',
                'addedBy',
                'closer',
                'ownerConsentBy',
              ]),
              ...data.money.map((r) => [
                r.paidOn,
                r.recordedOn,
                r.receiptNo,
                commission.receiptKinds[r.kind],
                pounds(r.amount),
                r.lineNo,
                r.dealNo,
                deals.capacities[r.capacity],
                pounds(r.lineNet),
                pounds(r.lineVat),
                pounds(r.lineGross),
                source(r.source),
                r.sourceStaff ?? '',
                r.addedBy ?? '',
                r.closer ?? '',
                r.ownerConsentBy ?? '',
              ]),
            ]
          : [
              head(['propertyNo', 'publishedOn', 'source', 'sourceStaff', 'addedBy']),
              ...data.published.map((p) => [
                p.propertyNo,
                p.publishedOn,
                source(p.source),
                p.sourceStaff ?? '',
                p.addedBy ?? '',
              ]),
            ];
      downloadCsv(`madar-${file}-${month!.slice(0, 7)}.csv`, rows);
    },
  });
  return (
    <Panel title={words.exportTitle}>
      <p className="text-caption text-muted">{words.exportNote}</p>
      {month ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={send.isPending} onClick={() => send.mutate('money')}>
            {words.exportMoney}
          </Button>
          <Button disabled={send.isPending} onClick={() => send.mutate('published')}>
            {words.exportPublished}
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-caption">{words.exportMonthOnly}</p>
      )}
      <Failure error={send.error} />
    </Panel>
  );
}
