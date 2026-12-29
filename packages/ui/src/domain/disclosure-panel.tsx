import type { ReactNode } from 'react';
import { Money } from '../components/text';

/**
 * Everything BR-47 requires before the code button. It has no way to be hidden or collapsed:
 * that is a legal requirement, so do not add one.
 */
export function DisclosurePanel({
  rate,
  payer,
  base,
  dueWhen,
  vat,
  example,
  exampleOf = 'عقد',
}: {
  rate: string;
  payer: string;
  base: string;
  dueWhen: string;
  vat: string;
  example: {
    pricePiastres: string;
    commissionPiastres: string;
    /** With both, the tax and what is paid in all are said apart from the commission. */
    vatPiastres?: string;
    totalPiastres?: string;
  };
  /** What the example's price is: a contract, or a month's rent. */
  exampleOf?: string;
}) {
  const rows: [string, ReactNode][] = [
    ['العمولة', rate],
    ['تتحسب على', base],
    ['مين بيدفعها', payer],
    ['تتدفع إمتى', dueWhen],
    ['الضريبة', vat],
  ];
  return (
    <section
      aria-label="عمولة مدار"
      className="rounded-panel border border-accent bg-surface p-4.5"
    >
      <p className="text-section font-semibold">البحث والمعاينة ببلاش. العمولة بس لو الصفقة تمت.</p>
      <dl className="divide-y divide-line py-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6 py-2">
            <dt className="shrink-0 text-muted">{label}</dt>
            <dd className="text-end font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="rounded-control bg-sunken px-3 py-2">
        مثال: {exampleOf} بـ <Money piastres={example.pricePiastres} className="font-semibold" />،
        عمولتك <Money piastres={example.commissionPiastres} className="font-semibold" />
        {example.vatPiastres && example.totalPiastres ? (
          <>
            ، الضريبة <Money piastres={example.vatPiastres} className="font-semibold" />، الإجمالي{' '}
            <Money piastres={example.totalPiastres} className="font-semibold" />.
          </>
        ) : (
          '.'
        )}
      </p>
    </section>
  );
}
