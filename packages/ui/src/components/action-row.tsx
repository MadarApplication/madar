import { ChevronLeft, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ElementType } from 'react';
import { cn } from '../lib/cn';

interface Body {
  icon: LucideIcon;
  title: string;
  text: string;
  danger?: boolean;
}

const row =
  'group flex w-full items-center gap-4 py-4 text-start transition-colors duration-[120ms] hover:bg-sunken';

function RowBody({ icon: Icon, title, text, danger = false }: Body) {
  return (
    <>
      <span
        className={cn(
          'grid size-11 shrink-0 place-items-center rounded-control',
          danger ? 'bg-danger-tint text-danger' : 'bg-sunken text-action',
        )}
      >
        <Icon aria-hidden className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-h3 font-bold', danger && 'text-danger')}>{title}</span>
        <span className="block text-table text-muted">{text}</span>
      </span>
      <ChevronLeft
        aria-hidden
        className="size-5 shrink-0 text-control transition-transform duration-[180ms] group-hover:-translate-x-1 group-hover:text-action"
      />
    </>
  );
}

/** One thing a person can do, and what it leads to, before they press it. Goes in an ActionList. */
export function ActionRow({
  icon,
  title,
  text,
  danger,
  ...props
}: Body & Omit<ComponentProps<'button'>, keyof Body | 'type' | 'className'>) {
  return (
    <button type="button" className={row} {...props}>
      <RowBody {...{ icon, title, text }} {...(danger && { danger })} />
    </button>
  );
}

/** `as` takes the router's own link, so that the page changes without loading again. */
export function ActionLink({
  href,
  as: Link = 'a',
  ...body
}: Body & { href: string; as?: ElementType<{ href: string; className: string }> }) {
  return (
    <Link href={href} className={row}>
      <RowBody {...body} />
    </Link>
  );
}

export function ActionList(props: ComponentProps<'ul'>) {
  return (
    <ul
      {...props}
      className="stagger divide-y divide-line border-t border-b border-line border-t-control"
    />
  );
}
