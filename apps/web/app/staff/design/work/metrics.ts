import { SALES } from './cast';
import type { AreaKey, PersonKey, Work } from './model';
import { isLate, isOpen, needsAttendance } from './rules';
import { at, daysFromToday } from './time';

/**
 * The figures of the home screen, by the definitions in document 12 §5. They are counted from the
 * same records as the other screens, and from the `ARCHIVE`.
 */
export const FOUR = ['verified', 'qualified', 'viewings', 'deals'] as const;
export type Four = (typeof FOUR)[number];

interface Event {
  metric: Four;
  at: string;
  area: AreaKey;
  person: PersonKey | null;
}
function events(w: Work): Event[] {
  const list: Event[] = [];
  for (const p of w.properties) {
    if (p.second) {
      list.push({ metric: 'verified', at: p.second.at, area: p.area, person: p.added.by });
    }
  }
  for (const r of w.requests) {
    if (r.qualifiedAt) {
      list.push({ metric: 'qualified', at: r.qualifiedAt, area: r.area, person: r.assignee });
    }
  }
  const areaOf = new Map(w.properties.map((p) => [p.ref, p.area]));
  for (const v of w.viewings) {
    if (v.state !== 'attended') continue;
    list.push({ metric: 'viewings', at: v.at, area: areaOf.get(v.property)!, person: v.by });
  }
  for (const d of w.deals) {
    if (d.stage !== 'completed' || !d.endedAt) continue;
    list.push({
      metric: 'deals',
      at: d.endedAt,
      area: areaOf.get(d.property)!,
      person: d.runBy,
    });
  }
  return list;
}

export type Period = 7 | 30;
/** The last 7 or 30 days, with today. */
const within = (at: string, period: Period) => {
  const day = daysFromToday(at);
  return day <= 0 && day > -period;
};

/**
 * What happened in each of the 30 weeks before this one, the latest first. The demo's lists do not
 * hold the closed requests of those weeks, so the weeks are filled up to these counts. That way
 * every period, every line and every division on the page is one count of the same events.
 */
const ARCHIVE: Partial<Record<Four, number[]>> = {
  qualified: [
    12, 13, 10, 13, 12, 9, 8, 9, 5, 7, 6, 6, 5, 5, 6, 4, 5, 4, 4, 5, 3, 4, 3, 4, 3, 3, 2, 3, 2, 2,
  ],
  viewings: [
    8, 8, 7, 5, 7, 5, 4, 5, 4, 4, 3, 3, 3, 3, 2, 3, 2, 2, 3, 2, 2, 2, 1, 2, 1, 1, 1, 1, 1, 1,
  ],
};
const PLACES: AreaKey[] = ['ramadan', 'fifth', 'ramadan', 'nasr'];
function withArchive(recorded: Event[]): Event[] {
  const all = [...recorded];
  for (const metric of FOUR) {
    ARCHIVE[metric]?.forEach((target, i) => {
      const week = i + 1;
      const there = recorded.filter(
        (e) => e.metric === metric && Math.floor(-daysFromToday(e.at) / 7) === week,
      ).length;
      for (let n = there; n < target; n += 1) {
        const area = PLACES[(n + i) % PLACES.length]!;
        const people = SALES[area];
        all.push({
          metric,
          at: at(-(week * 7 + (n % 7))),
          area,
          person: people[n % people.length]!,
        });
      }
    });
  }
  return all;
}

export type Counts = Record<Four, number>;
const none = (): Counts => ({ verified: 0, qualified: 0, viewings: 0, deals: 0 });

export function fourNumbers(w: Work, period: Period) {
  const now = none();
  const areas: Record<AreaKey, Counts> = { ramadan: none(), fifth: none(), nasr: none() };
  const people = new Map<PersonKey, Counts>();
  const all = withArchive(events(w));
  for (const e of all) {
    if (!within(e.at, period)) continue;
    now[e.metric] += 1;
    areas[e.area][e.metric] += 1;
    if (e.person) {
      const counts = people.get(e.person) ?? none();
      counts[e.metric] += 1;
      people.set(e.person, counts);
    }
  }
  const series = Object.fromEntries(FOUR.map((m) => [m, lately(all, m, period, 7)])) as Record<
    Four,
    number[]
  >;
  return { now, areas, people, series };
}

/** The counts of the last few periods, the oldest first and this one last. */
const lately = (all: Event[], metric: Four, period: Period, periods: number) =>
  Array.from({ length: periods }, (_, i) => {
    const back = periods - 1 - i;
    return all.filter(
      (e) => e.metric === metric && Math.floor(-daysFromToday(e.at) / period) === back,
    ).length;
  });

export function weekly(w: Work) {
  const all = withArchive(events(w));
  return {
    qualified: lately(all, 'qualified', 7, 12),
    viewings: lately(all, 'viewings', 7, 12),
  };
}

const sum = (amounts: string[]) => String(amounts.reduce((total, a) => total + BigInt(a), 0n));
/** Net where nothing is due yet, gross for what is owed or paid (document 12 §5). */
export function money(w: Work) {
  const lines = w.deals.flatMap((d) => d.lines);
  const owed = lines.filter((l) => l.state === 'due' || l.state === 'partly_collected');
  return {
    expected: sum(
      lines.filter((l) => l.state === 'expected' || l.state === 'pending').map((l) => l.net),
    ),
    uncollected: sum(owed.map((l) => String(BigInt(l.gross) - BigInt(l.collected)))),
    collected: sum(
      w.deals.flatMap((d) => d.receipts.filter((r) => within(r.at, 30)).map((r) => r.amount)),
    ),
  };
}

/** What waits for someone, for the home screen and the marks in the menu. */
export function waiting(w: Work) {
  const open = w.requests.filter(isOpen);
  return {
    open,
    unassigned: open.filter((r) => r.assignee === null),
    late: open.filter(isLate),
    acks: open.filter((r) => r.ack === 'pending'),
    attendance: w.viewings.filter(needsAttendance),
    today: w.viewings.filter((v) => v.state !== 'cancelled' && daysFromToday(v.at) === 0),
    second: w.properties.filter((p) => p.state === 'second'),
  };
}
