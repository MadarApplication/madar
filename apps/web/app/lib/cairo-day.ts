const cairoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
const HOUR = 3_600_000;

/**
 * The moment a day began in Cairo, `daysAgo` days before `now`. Cairo is two hours ahead of UTC in
 * winter and three in summer, and the browser may be somewhere else.
 */
export function startOfCairoDay(daysAgo = 0, now = new Date()): Date {
  const [year, month, day] = cairoDate.format(now).split('-').map(Number);
  const midnight = Date.UTC(year!, month! - 1, day! - daysAgo);
  const wanted = new Date(midnight).toISOString().slice(0, 10);
  const summer = new Date(midnight - 3 * HOUR);
  return cairoDate.format(summer) === wanted ? summer : new Date(midnight - 2 * HOUR);
}
