'use client';
import { formatPounds, parsePiastres } from '@madar/contracts';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { type Lang, useLang, useUiText } from '../lib/lang';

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
  const { currency } = useUiText();
  return (
    <span className={cn('tabular whitespace-nowrap', className)}>
      {/* Isolated, so that a minus sign stays in front of its number in Arabic. */}
      <bdi dir="ltr">{formatPounds(parsePiastres(piastres))}</bdi>{' '}
      <span className="text-[0.8em] font-normal">{currency}</span>
    </span>
  );
}

// `ar-EG-u-nu-latn`: Arabic month names with 0–9, as in contracts and bank transfers.
export const LOCALES: Record<Lang, string> = { ar: 'ar-EG-u-nu-latn', en: 'en-GB' };
const STYLES = {
  date: { dateStyle: 'long' },
  time: { dateStyle: 'long', timeStyle: 'short' },
  short: { day: 'numeric', month: 'long' },
  day: { weekday: 'long', day: 'numeric', month: 'long' },
  clock: { hour: 'numeric', minute: '2-digit' },
  weekday: { weekday: 'short' },
  number: { day: 'numeric' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

const formats = new Map<string, Intl.DateTimeFormat>();
/** `day` is "Monday 28 December", `short` leaves out the year, `clock` is the hour. Cairo time. */
export function formatDate(value: string | Date, lang: Lang, style: keyof typeof STYLES = 'date') {
  const key = `${lang}:${style}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(LOCALES[lang], { ...STYLES[style], timeZone: 'Africa/Cairo' });
    formats.set(key, format);
  }
  return format.format(new Date(value));
}

export function DateText({ value, as = 'date' }: { value: string; as?: keyof typeof STYLES }) {
  return <time dateTime={value}>{formatDate(value, useLang(), as)}</time>;
}

/** The size of a file, short enough to compare: 840 KB, 2.4 MB. */
export function FileSize({ bytes }: { bytes: number }) {
  const { fileSize } = useUiText();
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  const text =
    kilobytes < 1024
      ? fileSize(String(kilobytes), 'KB')
      : fileSize(String(Number((bytes / 1024 ** 2).toFixed(1))), 'MB');
  return <span className="tabular whitespace-nowrap">{text}</span>;
}
