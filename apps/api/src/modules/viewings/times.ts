/** The database reads this as a time on a clock in Cairo, summer time included. */
export const cairo = (date: string, time: string) => `${date} ${time} Africa/Cairo`;

/** An array of them, in the text form that PostgreSQL reads. */
export const cairoTimes = (times: { date: string; time: string }[]) =>
  `{${times.map((t) => `"${cairo(t.date, t.time)}"`).join(',')}}`;
