/** A viewing is at a time in Cairo, wherever the reader's computer is. */
const zone = 'Africa/Cairo';
const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone });
export const cairoDayOf = (at: string | Date) => day.format(new Date(at));
export const cairoTimeOf = (at: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(
    new Date(at),
  );
/** A day in the form that dates are sent in, some days after another. */
export const addDays = (from: string, days: number) =>
  new Date(Date.parse(`${from}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
