import { expect, it } from 'vitest';
import { startOfCairoDay } from '../app/lib/cairo-day';

it.each([
  // [now, days ago, start of that day]
  ['2026-12-29T10:00:00Z', 0, '2026-12-28T22:00:00.000Z'],
  // Already the next day in Cairo.
  ['2026-12-29T22:30:00Z', 0, '2026-12-29T22:00:00.000Z'],
  ['2026-07-15T12:00:00Z', 0, '2026-07-14T21:00:00.000Z'],
  ['2027-01-03T12:00:00Z', 6, '2026-12-27T22:00:00.000Z'],
  // Summer time began on Friday 24 April 2026: that day has no midnight and starts at 01:00.
  ['2026-04-24T12:00:00Z', 0, '2026-04-23T22:00:00.000Z'],
  ['2026-04-25T12:00:00Z', 0, '2026-04-24T21:00:00.000Z'],
  // It ended at the end of Thursday 29 October 2026.
  ['2026-10-30T12:00:00Z', 0, '2026-10-29T22:00:00.000Z'],
  ['2026-10-30T12:00:00Z', 1, '2026-10-28T21:00:00.000Z'],
])('at %s, %i days ago began at %s', (now, daysAgo, expected) => {
  expect(startOfCairoDay(daysAgo, new Date(now)).toISOString()).toBe(expected);
});
