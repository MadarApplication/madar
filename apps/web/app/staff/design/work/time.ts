/**
 * The demo stops the clock, so that "today" and "late" mean the same thing on the server, in the
 * browser and in the tests. It is a Tuesday morning.
 */
const TODAY = Date.UTC(2026, 11, 29);
const DAY = 24 * 60 * 60 * 1000;

/** A moment in Cairo, counted from the demo's today. Every date used here is in winter time. */
export function at(days: number, time = '10:00'): string {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return new Date(TODAY + days * DAY + (hour - 2) * 3_600_000 + minute * 60_000).toISOString();
}
export const NOW = at(0, '11:40');

const cairoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
/** `2026-12-29`, as in Cairo. */
export const dayKey = (iso: string) => cairoDay.format(new Date(iso));
/** Whole days from the demo's today: 0 today, 1 tomorrow, -1 yesterday. */
export const daysFromToday = (iso: string) =>
  Math.round((Date.parse(`${dayKey(iso)}T00:00:00Z`) - TODAY) / DAY);
export const addDays = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * DAY).toISOString();

export function addMonths(iso: string, months: number): string {
  const date = new Date(iso);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString();
}

/** The day of a date field, at a working hour. */
export const fromDateField = (value: string, time = '10:00') =>
  at(Math.round((Date.parse(`${value}T00:00:00Z`) - TODAY) / DAY), time);

/** Weeks run from Saturday to Friday. The demo's today is the fourth day of its week. */
export const weekDays = (weeksAhead: number) =>
  Array.from({ length: 7 }, (_, i) => weeksAhead * 7 + i - 3);
