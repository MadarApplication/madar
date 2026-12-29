'use client';
import type { ReactNode } from 'react';
import { type Column, DataTable } from '../components/data-table';
import { StatusTag, type Tone } from '../components/status';
import { Money } from '../components/text';
import { useUiText } from '../lib/lang';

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

const AMOUNTS = ['net', 'vat', 'gross', 'collected', 'remaining'] as const;

export function CommissionLines({ rows }: { rows: CommissionRow[] }) {
  const text = useUiText().commission;
  return (
    <DataTable
      caption={text.caption}
      rows={rows}
      rowKey={(r) => r.party}
      columns={[
        {
          key: 'party',
          header: text.party,
          cell: (r) => <span className="font-medium">{r.party}</span>,
        },
        {
          key: 'evidence',
          header: text.evidence,
          cell: (r) => ('noLineBecause' in r ? r.noLineBecause : r.evidence),
        },
        {
          key: 'status',
          header: text.status,
          cell: (r) =>
            'noLineBecause' in r ? (
              <StatusTag tone="neutral">{text.noLine}</StatusTag>
            ) : (
              <StatusTag tone={r.status.tone}>{r.status.label}</StatusTag>
            ),
        },
        ...AMOUNTS.map((key): Column<CommissionRow> => ({
          key,
          header: text[key],
          numeric: true,
          hideOnPhone: (r) => 'noLineBecause' in r,
          cell: (r) => ('noLineBecause' in r ? '—' : <Money piastres={r[key]} />),
        })),
      ]}
    />
  );
}
