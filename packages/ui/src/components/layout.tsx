import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export function PageHeader({
  title,
  description,
  crumbs = [],
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  crumbs?: { label: string; href: string }[];
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-6">
      <div className="min-w-0">
        {crumbs.length > 0 && (
          <nav aria-label="مسار الصفحة" className="pb-1 text-caption text-muted">
            <ol className="flex flex-wrap items-center gap-1">
              {crumbs.map((c) => (
                <li key={c.href} className="flex items-center gap-1">
                  <a href={c.href} className="hover:text-ink hover:underline">
                    {c.label}
                  </a>
                  <ChevronLeft aria-hidden className="size-3.5" />
                </li>
              ))}
            </ol>
          </nav>
        )}
        <h1 className="text-title font-bold text-balance text-action">{title}</h1>
        {description && <p className="max-w-prose text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** The reading width and side margins of a workspace page. */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('mx-auto w-full max-w-7xl px-4 py-8 md:px-8 lg:py-10', className)}>
      {children}
    </div>
  );
}

/** Deeper overhead and pale at the horizon. */
export const SKY = 'bg-linear-to-b from-haze via-sunken to-canvas';

/** The open sky above a page: its title, its one next step, and a picture that carries real data. */
export function PageSky({
  title,
  description,
  actions,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={SKY}>
      <header className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-4 pt-6 pb-4 md:px-8 md:pt-10">
        <div className="min-w-0">
          <h1 className="text-title font-bold text-balance text-action">{title}</h1>
          {description && <div className="max-w-prose text-ink">{description}</div>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  );
}

/** Sections are separated by a hairline and space. A box is only for a self-contained object. */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('border-t border-line py-6', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-4">
        <h2 className="text-h2 font-bold">{title}</h2>
        {aside && <div className="text-caption text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-panel border border-line bg-surface p-5', className)}>
      {children}
    </div>
  );
}

export function KeyValues({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {items.map(({ label, value }) => (
        <div
          key={label}
          className="flex items-baseline justify-between gap-4 border-b border-line pb-2"
        >
          <dt className="text-muted">{label}</dt>
          <dd className="text-end font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
