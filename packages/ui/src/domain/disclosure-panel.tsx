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
}: {
  rate: string;
  payer: string;
  base: string;
  dueWhen: string;
  vat: string;
  example: { pricePiastres: string; commissionPiastres: string };
}) {
  const rows: [string, ReactNode][] = [
    ['العمولة', rate],
    ['تتحسب على', base],
    ['مين بيدفعها', payer],
    ['تتدفع إمتى', dueWhen],
    ['الضريبة', vat],
  ];
  return (
    <section aria-label="عمولة مدار" className="border-y-2 border-action py-4">
      <p className="text-h3 font-bold">البحث والمعاينة ببلاش. العمولة بس لو الصفقة تمت.</p>
      <dl className="divide-y divide-line pt-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6 py-2">
            <dt className="shrink-0 text-muted">{label}</dt>
            <dd className="text-end font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="bg-sunken px-3 py-2">
        مثال: عقد بـ <Money piastres={example.pricePiastres} className="font-bold" />، عمولتك{' '}
        <Money piastres={example.commissionPiastres} className="font-bold" />.
      </p>
    </section>
  );
}
