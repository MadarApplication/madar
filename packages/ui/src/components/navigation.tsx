'use client';
import { ChevronRight } from 'lucide-react';
import { Tabs as Radix } from 'radix-ui';
import { type ElementType, Fragment, type ReactNode, useEffect, useRef } from 'react';
import { useUiText } from '../lib/lang';
import { Button } from './button';

export interface Crumb {
  label: string;
  /** Left out for a group, which has no page of its own, and for the page that is open. */
  href?: string;
}

/** `as` takes the router's own link, so that the page changes without loading again. */
export function Breadcrumbs({
  items,
  as: Link = 'a',
  label,
}: {
  items: Crumb[];
  as?: ElementType;
  /** Only for a second path on the same page. */
  label?: string;
}) {
  const text = useUiText();
  return (
    <nav aria-label={label ?? text.breadcrumbs} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5">
        {items.map((c, i) => (
          <Fragment key={c.label}>
            {i > 0 && (
              <li aria-hidden className="shrink-0">
                <ChevronRight className="flip size-3.5 text-icon" />
              </li>
            )}
            <li className="truncate" {...(i === items.length - 1 && { 'aria-current': 'page' })}>
              {c.href ? (
                <Link href={c.href} className="text-muted hover:text-ink hover:underline">
                  {c.label}
                </Link>
              ) : (
                <span className={i === items.length - 1 ? 'font-medium' : 'text-muted'}>
                  {c.label}
                </span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}

/** Pages count from 1, as in the address. The buttons disappear when one page holds everything. */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const text = useUiText();
  const last = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  return (
    <nav
      aria-label={text.pages}
      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
    >
      <p role="status" className="tabular text-caption text-muted">
        {text.range(from, Math.min(total, from + pageSize - 1), total)}
      </p>
      {last > 1 && (
        <div className="flex gap-1.5">
          <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            {text.previous}
          </Button>
          <Button size="sm" disabled={page >= last} onClick={() => onPage(page + 1)}>
            {text.next}
          </Button>
        </div>
      )}
    </nav>
  );
}

/** Parts of one record. Each tab's content is on the page only while it is open. */
export function Tabs({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: { value: string; label: string; count?: number; content: ReactNode }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // On a phone the open tab may be past the edge. This moves the row of tabs and not the page.
    const row = list.current?.getBoundingClientRect();
    const tab = list.current?.querySelector('[data-state=active]')?.getBoundingClientRect();
    if (!row || !tab) return;
    const past = Math.max(0, tab.right - row.right) + Math.min(0, tab.left - row.left);
    if (past) list.current?.scrollBy({ left: past });
  }, [value]);
  return (
    <Radix.Root value={value} onValueChange={onChange}>
      <Radix.List
        ref={list}
        aria-label={label}
        className="flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]"
      >
        {tabs.map((t) => (
          <Radix.Trigger
            key={t.value}
            value={t.value}
            className="-mb-px flex min-h-11 items-center gap-1.5 border-b-2 border-transparent px-3 whitespace-nowrap text-muted transition-colors hover:text-ink focus-visible:-outline-offset-2 data-[state=active]:border-accent data-[state=active]:font-medium data-[state=active]:text-ink md:min-h-10"
          >
            {t.label}
            {t.count !== undefined && (
              <span className="tabular rounded-full bg-sunken px-1.5 text-caption text-muted">
                {t.count}
              </span>
            )}
          </Radix.Trigger>
        ))}
      </Radix.List>
      {tabs.map((t) => (
        <Radix.Content key={t.value} value={t.value} className="animate-enter pt-4">
          {t.content}
        </Radix.Content>
      ))}
    </Radix.Root>
  );
}
