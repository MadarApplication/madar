import { StreetDrawing } from '@madar/ui';
import type { ReactNode } from 'react';

/**
 * The slogan, the title and "nothing residential" are the words of the specification (§1.1, D-42).
 * Whatever the visitor does first sits in the navy ground under the street.
 */
export function PublicHero({ children }: { children: ReactNode }) {
  return (
    <section>
      <div className="mx-auto max-w-6xl px-5 pt-8 md:pt-9">
        <p className="pb-3 text-lead font-semibold text-accent-text">من المصنع للمحل</p>
        <h1 className="text-hero font-semibold">
          {/* Fixed line breaks, so that a late font moves nothing. */}
          <span className="block">عقارات الشغل الموثقة:</span>{' '}
          <span className="block">مصانع، مخازن، محلات</span>
        </h1>
        <p className="max-w-xl pt-3 text-lead text-muted">
          مفيش سكني. كل عقار متراجع قبل ما تشوفه، والبحث والمعاينة ببلاش.
        </p>
      </div>
      <StreetDrawing className="mt-2 h-48 w-full md:h-72" />
      <div className="on-frame bg-frame text-on-frame">
        <div className="mx-auto max-w-6xl px-5 pb-7">{children}</div>
      </div>
    </section>
  );
}
