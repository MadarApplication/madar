'use client';
import { useId } from 'react';
import { cn } from '../lib/cn';
import { useLang } from '../lib/lang';
import { formatDate } from './text';

/** The seven days of a week, to choose one. Each says how much is in it before it is opened. */
export function WeekStrip({
  label,
  days,
  value,
  onChange,
}: {
  label: string;
  days: {
    /** Any moment of the day. */
    date: string;
    count: number;
    /** Something in that day waits for a person. Said in words, for the reader of the screen. */
    alert?: string | undefined;
    today?: boolean;
    /** How the count is read, such as "3 viewings". */
    countText: string;
  }[];
  /** The place of the open day in `days`. Null when it is in another week. */
  value: number | null;
  onChange: (day: number) => void;
}) {
  const lang = useLang();
  const name = useId();
  return (
    <fieldset className="grid grid-cols-7 gap-1 rounded-panel border border-line bg-surface p-1">
      <legend className="sr-only">{label}</legend>
      {days.map((d, i) => (
        <label
          key={d.date}
          className="relative flex min-w-0 cursor-pointer flex-col items-center rounded-control py-1.5 text-muted transition-colors hover:bg-canvas has-checked:bg-selected has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-focus"
        >
          <input
            type="radio"
            name={name}
            checked={value === i}
            onChange={() => onChange(i)}
            className="sr-only"
          />
          <span className="sr-only">{formatDate(d.date, lang, 'day')}, </span>
          <span aria-hidden className="max-w-full truncate text-caption">
            {formatDate(d.date, lang, 'weekday')}
          </span>
          <span
            aria-hidden
            className={cn(
              'tabular grid size-8 place-items-center rounded-full text-lead font-semibold',
              d.today && 'bg-action text-on-action',
              !d.today && 'text-ink',
            )}
          >
            {formatDate(d.date, lang, 'number')}
          </span>
          <span className="flex h-5 items-center gap-1 text-caption">
            <span className="sr-only">{d.countText}</span>
            <span aria-hidden className="tabular">
              {d.count > 0 ? d.count : '–'}
            </span>
            {d.alert && (
              <>
                <span aria-hidden className="size-1.75 rotate-45 bg-warning-mark" />
                <span className="sr-only">, {d.alert}</span>
              </>
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
