import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ElementType } from 'react';
import { cn } from '../lib/cn';

interface Body {
  icon: LucideIcon;
  title: string;
  text?: string;
  danger?: boolean;
}

const row =
  'flex w-full items-center gap-3 px-4.5 py-2.75 text-start transition-colors hover:bg-canvas focus-visible:-outline-offset-2';

function RowBody({ icon: Icon, title, text, danger = false }: Body) {
  return (
    <>
      <Icon
        aria-hidden
        className={cn('size-4 shrink-0', danger ? 'text-danger-mark' : 'text-icon')}
      />
      <span className="min-w-0 flex-1">
        <span className={cn('block font-medium', danger && 'text-danger')}>{title}</span>
        {text && <span className="block text-caption text-muted">{text}</span>}
      </span>
      <ChevronRight aria-hidden className="flip size-4 shrink-0 text-icon" />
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
      <RowBody {...{ icon, title }} {...(text && { text })} {...(danger && { danger })} />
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

/** Rows from edge to edge of the panel around them. */
export const ActionList = (props: Omit<ComponentProps<'ul'>, 'className'>) => (
  <ul {...props} className="divide-y divide-line" />
);
