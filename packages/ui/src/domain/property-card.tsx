import { MapPin } from 'lucide-react';
import type { ReactNode } from 'react';
import { Ltr, Money } from '../components/text';

/** The public view of a property. It has no slot for an address or an owner (BR-30). */
export function PropertyCard({
  href,
  title,
  area,
  operation,
  pricePiastres,
  refNo,
  specs,
  image,
}: {
  href: string;
  title: string;
  /** District only, never a street. */
  area: string;
  operation: 'sale' | 'rent';
  pricePiastres: string;
  refNo: string;
  specs: { label: string; value: string }[];
  image: ReactNode;
}) {
  return (
    <article className="relative flex flex-col overflow-hidden rounded-panel border border-line bg-surface transition-colors focus-within:border-focus hover:border-control">
      <div className="aspect-[16/10] overflow-hidden bg-sunken [&>*]:size-full [&>*]:object-cover">
        {image}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <p className="flex items-center gap-1 text-caption text-muted">
            <MapPin aria-hidden className="size-3.5" />
            {area}
          </p>
          <h3 className="text-lead font-semibold">
            <a href={href} className="after:absolute after:inset-0">
              {title}
            </a>
          </h3>
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-body">
          {specs.map((s) => (
            <div key={s.label} className="flex gap-1">
              <dt className="text-muted">{s.label}</dt>
              <dd className="font-medium">{s.value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-line pt-3">
          <p>
            <span className="block text-caption text-muted">
              {operation === 'sale' ? 'للبيع' : 'إيجار شهري'}
            </span>
            <Money piastres={pricePiastres} className="text-title font-semibold" />
          </p>
          <Ltr className="text-caption text-muted">{refNo}</Ltr>
        </div>
      </div>
    </article>
  );
}
