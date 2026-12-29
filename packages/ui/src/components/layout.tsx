import type { ElementType, ReactNode } from 'react';
import { cn } from '../lib/cn';

/** The reading width and side margins of a workspace page. */
export function PageBody({
  children,
  wide = false,
  className,
}: {
  children: ReactNode;
  /** For a page that is one large table or board. */
  wide?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'mx-auto w-full animate-enter px-4 py-5 md:px-7 md:pt-6 md:pb-12',
        !wide && 'max-w-7xl',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-5">
      <div className="min-w-0">
        <h1 className="text-title font-semibold text-balance outline-none">{title}</h1>
        {description && <div className="max-w-prose text-caption text-muted">{description}</div>}
      </div>
      {actions && (
        <div className="flex flex-wrap gap-2 max-md:w-full max-md:*:flex-1">{actions}</div>
      )}
    </header>
  );
}

/** A surface with a hairline and no shadow. It holds one subject. */
export function Panel({
  title,
  aside,
  flush = false,
  as: Element = 'section',
  className,
  children,
}: {
  title?: ReactNode;
  /** At the end of the title row: a count, a link or a control. */
  aside?: ReactNode;
  /** Rows, tables and figures bring their own margins. */
  flush?: boolean;
  as?: ElementType;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Element className={cn('min-w-0 rounded-panel border border-line bg-surface', className)}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4.5 pt-3.5 pb-2">
          <h2 className="text-section font-semibold">{title}</h2>
          {aside && <div className="text-caption text-muted">{aside}</div>}
        </div>
      )}
      {flush ? children : <div className={cn('px-4.5 pb-4.5', !title && 'pt-4.5')}>{children}</div>}
    </Element>
  );
}

const SPLITS = {
  /** The work, and beside it what helps to read it. */
  main: 'lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]',
  even: 'lg:grid-cols-2',
  three: 'sm:grid-cols-2 lg:grid-cols-3',
};
/** Panels side by side on a full screen, one under the other below that. */
export const Columns = ({
  split = 'main',
  children,
}: {
  split?: keyof typeof SPLITS;
  children: ReactNode;
}) => <div className={cn('grid items-start gap-4', SPLITS[split])}>{children}</div>;

/** Labels and values of one record. Label and value stay on one line wherever they fit. */
export function KeyValues({
  items,
  columns = 1,
}: {
  items: { label: string; value: ReactNode }[];
  columns?: 1 | 2;
}) {
  return (
    <dl className={cn('grid gap-x-10', columns === 2 && 'md:grid-cols-2')}>
      {items.map(({ label, value }) => (
        <div
          key={label}
          className="flex items-baseline justify-between gap-5 border-t border-line py-2 first:border-t-0"
        >
          <dt className="shrink-0 text-caption text-muted">{label}</dt>
          <dd className="min-w-0 text-end font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface Figure {
  label: string;
  value: ReactNode;
  /** What the number is compared with, in words. */
  note?: ReactNode;
  /** Across from the number, such as a Sparkline. */
  aside?: ReactNode;
}

/** The dashboard's few numbers in one row, divided by hairlines. They never count up. */
export function Figures({
  items,
  label,
  framed = true,
}: {
  items: Figure[];
  label: string;
  /** False inside a panel, which has a frame already. */
  framed?: boolean;
}) {
  return (
    <dl
      aria-label={label}
      className={cn(
        'grid grid-cols-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none',
        framed ? 'rounded-panel border border-line bg-surface' : 'border-t border-line',
      )}
    >
      {items.map((f, i) => (
        <div
          key={f.label}
          className={cn(
            'min-w-0 border-line px-4.5 py-4',
            i % 2 === 1 && 'max-lg:border-s',
            i > 1 && 'max-lg:border-t',
            i > 0 && 'lg:border-s',
            // The last of an odd number takes the whole row.
            i % 2 === 0 && i === items.length - 1 && 'max-lg:col-span-2',
          )}
        >
          <dt className="text-caption text-muted">{f.label}</dt>
          <dd className="flex items-center justify-between gap-3">
            <span className="tabular text-title font-semibold sm:text-figure">{f.value}</span>
            {f.aside}
          </dd>
          {f.note && <dd className="text-caption text-muted">{f.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** The top of a record's own page: what it is, where it stands, and the one thing to do next. */
export function RecordHeader({
  mark,
  title,
  titleAs: Title = 'h1',
  subtitle,
  status,
  figure,
  next,
}: {
  mark?: ReactNode;
  title: ReactNode;
  /** Lower only where the page already has its title. */
  titleAs?: 'h1' | 'h2' | 'h3';
  subtitle?: ReactNode;
  status?: ReactNode;
  figure?: Figure;
  /** A NextStep. */
  next?: ReactNode;
}) {
  return (
    <header className="overflow-hidden rounded-panel border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4.5 py-4 md:px-5">
        {mark}
        <div className="min-w-0 flex-1 basis-48">
          <Title className="text-title font-semibold text-balance outline-none">{title}</Title>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
            {subtitle}
            {status}
          </div>
        </div>
        {figure && (
          <dl className="max-md:w-full md:text-end">
            <dt className="text-caption text-muted">{figure.label}</dt>
            <dd className="tabular text-figure font-semibold">{figure.value}</dd>
            {figure.note && <dd className="text-caption text-muted">{figure.note}</dd>}
          </dl>
        )}
      </div>
      {next}
    </header>
  );
}

/** `ready`: this person may act now. Otherwise the text names the rule and who can act. */
export function NextStep({
  icon,
  ready = true,
  children,
  action,
}: {
  icon: ReactNode;
  ready?: boolean;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-t border-line px-4.5 py-3 md:px-5 [&>svg]:size-4.5 [&>svg]:shrink-0',
        ready ? 'bg-selected [&>svg]:text-accent-text' : 'bg-canvas [&>svg]:text-warning-mark',
      )}
    >
      {icon}
      <div className="min-w-0 flex-1 basis-52">{children}</div>
      {action && <div className="flex gap-2 max-md:w-full max-md:*:flex-1">{action}</div>}
    </div>
  );
}
