import { formatEgp, parsePiastres } from '@madar/contracts';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/** Reference numbers, phones and file names. Without isolation they can reorder in Arabic text. */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={cn('tabular', className)}>
      {children}
    </bdi>
  );
}

/** Takes piastres as text, exactly as the API sends them. */
export function Money({ piastres, className }: { piastres: string; className?: string }) {
  return (
    <span className={cn('tabular whitespace-nowrap', className)}>
      {formatEgp(parsePiastres(piastres))}
    </span>
  );
}

// `ar-EG-u-nu-latn`: Arabic month names with 0–9, as in contracts and bank transfers.
const LOCALE = 'ar-EG-u-nu-latn';
const long = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeZone: 'Africa/Cairo' });
const withTime = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Africa/Cairo',
});

export function DateText({ value, time = false }: { value: string; time?: boolean }) {
  return <time dateTime={value}>{(time ? withTime : long).format(new Date(value))}</time>;
}
