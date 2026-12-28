import type { ReactNode } from 'react';
import { type Column, DataTable } from '../components/data-table';
import { StatusTag, type Tone } from '../components/status';
import { Money } from '../components/text';

export type CommissionRow =
  | {
      party: string;
      evidence: ReactNode;
      status: { tone: Tone; label: string };
      net: string;
      vat: string;
      gross: string;
      collected: string;
      remaining: string;
    }
  /** BR-39: a party without evidence has no line, and the reader is told why. */
  | { party: string; noLineBecause: string };

type Amount = 'net' | 'vat' | 'gross' | 'collected' | 'remaining';
const amount = (key: Amount, header: string): Column<CommissionRow> => ({
  key,
  header,
  numeric: true,
  hideOnPhone: (row) => 'noLineBecause' in row,
  cell: (row) => ('noLineBecause' in row ? '—' : <Money piastres={row[key]} />),
});

export function CommissionLines({ rows }: { rows: CommissionRow[] }) {
  return (
    <DataTable
      caption="سطور العمولة"
      rows={rows}
      rowKey={(r) => r.party}
      columns={[
        { key: 'party', header: 'الطرف', cell: (r) => <strong>{r.party}</strong> },
        {
          key: 'evidence',
          header: 'الإثبات',
          cell: (r) => ('noLineBecause' in r ? r.noLineBecause : r.evidence),
        },
        {
          key: 'status',
          header: 'الحالة',
          cell: (r) =>
            'noLineBecause' in r ? (
              <StatusTag tone="neutral">مفيش سطر</StatusTag>
            ) : (
              <StatusTag tone={r.status.tone}>{r.status.label}</StatusTag>
            ),
        },
        amount('net', 'الصافي'),
        amount('vat', 'الضريبة'),
        amount('gross', 'الإجمالي'),
        amount('collected', 'المحصّل'),
        amount('remaining', 'المتبقي'),
      ]}
    />
  );
}
