import { StreetDrawing } from '@madar/ui';
import type { ReactNode } from 'react';

/** The street stands on the navy ground, and whatever the visitor does first sits in that ground. */
export function PublicHero({ children }: { children: ReactNode }) {
  return (
    <section>
      <div className="mx-auto max-w-6xl px-5 pt-12 md:pt-16">
        <h1 className="max-w-4xl text-hero font-bold text-balance text-action">
          {/* Fixed line breaks: three lines on phones, two on wide screens, whatever font has loaded. */}
          <span className="block">من المصنع للمحل،</span>{' '}
          <span className="max-md:block">كل عقار متراجع</span>{' '}
          <span className="max-md:block">قبل ما تشوفه</span>
        </h1>
        <p className="max-w-xl pt-4 text-h2 text-muted">
          مصانع ومخازن وأراضي صناعية ومحلات، للبيع والإيجار. البحث والمعاينة ببلاش.
        </p>
      </div>
      <StreetDrawing className="mt-6 h-52 w-full md:h-72" />
      <div className="on-frame bg-frame text-on-frame">
        <div className="mx-auto max-w-6xl px-5 py-6">{children}</div>
      </div>
    </section>
  );
}
