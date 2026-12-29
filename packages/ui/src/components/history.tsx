import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Avatar } from './avatar';

/** What happened to one record, newest first. `done` is false for what is still expected. */
export function Timeline({
  label,
  items,
}: {
  label: string;
  items: { id: string; title: ReactNode; detail?: ReactNode; when?: ReactNode; done?: boolean }[];
}) {
  return (
    <ol aria-label={label}>
      {items.map(({ id, title, detail, when, done = true }, i) => (
        <li key={id} className="relative flex gap-3 py-1.5">
          {i < items.length - 1 && (
            <span aria-hidden className="absolute start-1 top-6 -bottom-2 w-px bg-line-strong" />
          )}
          <span
            aria-hidden
            className={cn(
              'relative mt-2 size-2.25 shrink-0 rounded-full border-2',
              done ? 'border-accent bg-accent' : 'border-line-strong bg-surface',
            )}
          />
          <div className="min-w-0 flex-1">
            <p>{title}</p>
            {detail && <div className="text-caption text-muted">{detail}</div>}
          </div>
          {when && <div className="shrink-0 pt-0.5 text-caption text-muted">{when}</div>}
        </li>
      ))}
    </ol>
  );
}

/** Who did what across many records. Each line starts with the person. */
export function ActivityList({
  label,
  items,
}: {
  label: string;
  items: { id: string; person: string; text: ReactNode; when: ReactNode }[];
}) {
  return (
    <ul aria-label={label}>
      {items.map((item) => (
        <li
          key={item.id}
          className="flex items-start gap-3 border-t border-line py-2.5 first:border-t-0"
        >
          <Avatar name={item.person} small />
          <p className="min-w-0 flex-1">
            <b className="font-medium">{item.person}</b> {item.text}
          </p>
          <div className="shrink-0 pt-0.5 text-caption text-muted">{item.when}</div>
        </li>
      ))}
    </ul>
  );
}
