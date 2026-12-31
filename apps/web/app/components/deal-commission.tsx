'use client';
import type { Deal } from '@madar/contracts';
import { DateText, Ltr, Money, Panel, StatusTag, type Tone } from '@madar/ui';
import { useWords } from '../i18n/words';
import { LineMoney } from './deal-money';

type Row = Deal['commission'][number];
export const LINE_TONES: Record<NonNullable<Row['state']>, Tone> = {
  expected: 'info',
  awaiting_approval: 'warning',
  due: 'info',
  partly_collected: 'warning',
  collected: 'success',
  cancelled: 'neutral',
};

/** BR-39, BR-53: each party has its line with its evidence, or the reason it has none. */
export function Commission({ deal: d }: { deal: Deal }) {
  const { deals, commission: words, join } = useWords();
  return (
    <Panel title={words.title} flush>
      <ul className="divide-y divide-line border-t border-line">
        {d.commission.map((c) => (
          <li key={c.capacity} className="flex flex-col gap-2 px-4.5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {deals.capacities[c.capacity]}
                {join}
                <span dir="auto">{d.parties.find((p) => p.capacity === c.capacity)?.name}</span>
              </p>
              <StatusTag tone={c.state ? LINE_TONES[c.state] : 'neutral'}>
                {c.state ? words.states[c.state] : words.noLine}
              </StatusTag>
            </div>
            {c.reason && <p className="text-caption">{words.reasons[c.reason]}</p>}
            {Object.values(c.evidence).length > 0 && (
              <p className="text-caption text-muted">
                {words.evidence}: <Ltr>{Object.values(c.evidence).join(', ')}</Ltr>
              </p>
            )}
            {c.line && c.state !== 'cancelled' && <Amounts line={c.line} />}
            {c.line && <LineMoney deal={d} line={c.line} />}
            {c.line && <History line={c.line} />}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Amounts({ line: l }: { line: NonNullable<Row['line']> }) {
  const { commission: words } = useWords();
  const rate =
    l.rateKind === 'fraction'
      ? words.ofValue(String(Number((Number(l.rate) * 100).toFixed(4))))
      : words.ofRent(l.rate);
  if (!l.net) return <p className="text-caption">{`${rate}. ${words.waitingContract}`}</p>;
  return (
    <>
      <p className="text-caption">{rate}</p>
      <dl className="grid grid-cols-3 gap-2">
        {(['net', 'vat', 'gross'] as const).map((key) => (
          <div key={key}>
            <dt className="text-caption text-muted">{words[key]}</dt>
            <dd className="font-medium">
              {l[key] ? <Money piastres={l[key]} /> : words.vatUnknown}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function History({ line: l }: { line: NonNullable<Row['line']> }) {
  const { commission: words, join } = useWords();
  return (
    <details>
      <summary className="cursor-pointer text-caption">
        <Ltr>{l.refNo}</Ltr>
        {join}
        {words.history}
      </summary>
      <ul className="text-caption text-muted">
        {l.history.map((h, i) => (
          <li key={`${h.at}-${i}`}>
            <DateText value={h.at} as="time" />
            {join}
            {words.states[h.state]}
            {h.net && (
              <>
                {join}
                <Money piastres={h.net} />
              </>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
