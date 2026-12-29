import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NAV } from '../app/components/staff-nav';
import * as commands from '../app/staff/design/work/commands';
import { DEALS } from '../app/staff/design/work/deals';
import { fourNumbers, money, waiting, weekly } from '../app/staff/design/work/metrics';
import { type ActivityKind, STAGES, type Work } from '../app/staff/design/work/model';
import { activityKind } from '../app/staff/design/work/names';
import { PROPERTIES } from '../app/staff/design/work/properties';
import { REQUESTS, VIEWINGS } from '../app/staff/design/work/requests';
import {
  isLate,
  isOpen,
  protectionEnds,
  whyNotConfirm,
  whyNotMove,
} from '../app/staff/design/work/rules';
import { addDays, at, dayKey, daysFromToday, NOW } from '../app/staff/design/work/time';

const work: Work = {
  properties: PROPERTIES,
  requests: REQUESTS,
  viewings: VIEWINGS,
  deals: DEALS,
};
const requestOf = (ref: string) => REQUESTS.find((r) => r.ref === ref)!;

describe('the demo screens tell one story', () => {
  it('names every record once and links only to records that exist', () => {
    for (const rows of Object.values(work) as { ref: string }[][]) {
      expect(new Set(rows.map((r) => r.ref)).size).toBe(rows.length);
      expect(rows.every((r) => r.ref.startsWith('DEMO-'))).toBe(true);
    }
    const properties = new Set(PROPERTIES.map((p) => p.ref));
    const requests = new Set(REQUESTS.map((r) => r.ref));
    expect(REQUESTS.every((r) => r.property === null || properties.has(r.property))).toBe(true);
    expect(VIEWINGS.every((v) => properties.has(v.property) && requests.has(v.request))).toBe(true);
    expect(DEALS.every((d) => properties.has(d.property) && requests.has(d.request))).toBe(true);
  });

  it('keeps the numbers of the approved picture', () => {
    const { open, unassigned, late, today, acks } = waiting(work);
    expect(STAGES.map((s) => open.filter((r) => r.stage === s).length)).toEqual([
      14, 17, 11, 8, 4, 3, 3,
    ]);
    expect([open.length, unassigned.length, late.length, today.length]).toEqual([60, 5, 8, 3]);
    expect(acks.length).toBeGreaterThan(0);
  });

  it('agrees between requests, viewings and deals', () => {
    for (const r of REQUESTS) {
      const visits = VIEWINGS.filter((v) => v.request === r.ref);
      const planned = visits.filter((v) => v.state === 'scheduled').length;
      expect(planned, r.ref).toBe(r.stage === 'scheduled' ? 1 : 0);
      const seen = visits.some((v) => v.state === 'attended');
      expect(seen, r.ref).toBe(STAGES.indexOf(r.stage as 'deal') > 3 || !isOpen(r));
      // BR-17: nobody is recorded as present before the acknowledgment is complete.
      if (seen) expect(r.ack).toBe('complete');
      if (r.property === null) expect(r.ack).toBe('none');
    }
    const running = DEALS.filter((d) => ['preliminary', 'documentation'].includes(d.stage));
    expect(running.map((d) => requestOf(d.request).stage)).toEqual(running.map(() => 'deal'));
    expect(REQUESTS.filter((r) => r.stage === 'deal')).toHaveLength(running.length);
    for (const d of DEALS) {
      const property = PROPERTIES.find((p) => p.ref === d.property)!;
      expect(property.op).toBe(d.op);
      // BR-24: whoever runs a deal never confirms it.
      expect(d.confirmed?.by).not.toBe(d.runBy);
      expect(BigInt(d.lines[0]!.collected) <= BigInt(d.lines[0]!.gross)).toBe(true);
    }
  });

  it('has nobody review a property they added, and never the same person twice', () => {
    for (const p of PROPERTIES.filter((x) => x.second)) {
      expect(new Set([p.added.by, p.first!.by, p.second!.by]).size).toBe(3);
    }
    // BR-29.
    for (const p of PROPERTIES.filter((x) => x.listing !== 'none'))
      expect(p.state).toBe('verified');
  });

  it('counts the home figures from the records', () => {
    for (const period of [7, 30] as const) {
      const { now, areas, people, series } = fourNumbers(work, period);
      for (const metric of ['verified', 'qualified', 'viewings', 'deals'] as const) {
        expect(Object.values(areas).reduce((n, a) => n + a[metric], 0)).toBe(now[metric]);
        expect([...people.values()].reduce((n, a) => n + a[metric], 0)).toBe(now[metric]);
        expect(series[metric].at(-1)).toBe(now[metric]);
      }
    }
    // A month holds its weeks, so the two periods and the line can be read beside each other.
    const month = fourNumbers(work, 30).now;
    const line = weekly(work).qualified;
    expect(month.qualified).toBeGreaterThanOrEqual(line.slice(-4).reduce((a, b) => a + b, 0));
    const week = fourNumbers(work, 7).now;
    expect(week).toEqual({ verified: 6, qualified: 15, viewings: 9, deals: 1 });
    expect(weekly(work).viewings.at(-1)).toBe(week.viewings);
    expect(money(work)).toEqual({
      expected: '188000000',
      uncollected: '15457500',
      collected: '5775000',
    });
  });
});

describe('the rules the demo shows', () => {
  const at0 = (stage: string, ack = 'complete') =>
    REQUESTS.find((r) => r.stage === stage && r.ack === ack && r.assignee)!;

  it('blocks what the specification forbids, and names the rule', () => {
    expect(whyNotMove(at0('scheduled', 'pending'), 'viewed')).toEqual({ rule: 'ack' });
    expect(whyNotMove(at0('scheduled'), 'viewed')).toBeNull();
    expect(whyNotMove(at0('negotiation'), 'deal')).toEqual({ rule: 'agreement' });
    expect(whyNotMove(at0('viewed'), 'contacted')).toEqual({ rule: 'back' });
    expect(whyNotMove(at0('contacted'), 'scheduled')).toEqual({ rule: 'step', next: 'qualified' });
    const free = REQUESTS.find((r) => r.assignee === null)!;
    expect(whyNotMove(free, 'contacted')).toEqual({ rule: 'assignee' });
  });

  it('lets anyone but the deal’s own person confirm it', () => {
    const [ready, own, early] = ['18', '16', '19'].map((no) =>
      DEALS.find((d) => d.ref.endsWith(no))!,
    );
    expect(whyNotConfirm(ready!, 'noha')).toBeNull();
    expect(whyNotConfirm(ready!, 'tarek')).toBe('own-deal');
    expect(whyNotConfirm(own!, 'noha')).toBe('own-deal');
    expect(whyNotConfirm(early!, 'noha')).toBe('stage');
  });

  it('counts the protection from the first interaction with the listing', () => {
    // A request with no listing has nothing to acknowledge and nothing to protect.
    for (const r of REQUESTS) expect(r.ack === 'none').toBe(r.property === null);
    const r = REQUESTS.find((x) => x.ack === 'pending')!;
    expect(protectionEnds(r)).toBe(addDays(r.listingAt!, 7));
    // Completed later, it still counts from the first request (BR-13).
    const done = commands.completeAck(r.ref, ['ورق', 'Paper'], 'hoda')(work);
    const ends = protectionEnds(done.requests.find((x) => x.ref === r.ref)!)!;
    expect(dayKey(ends).slice(0, 4)).toBe(String(Number(dayKey(r.listingAt!).slice(0, 4)) + 1));
    expect(dayKey(ends).slice(4)).toBe(dayKey(r.listingAt!).slice(4));
  });

  it('logs a call without moving the request', () => {
    const late = REQUESTS.find(isLate)!;
    const log = (kind: ActivityKind) =>
      commands
        .recordActivity(late.ref, {
          kind,
          kindName: activityKind(kind),
          note: 'x',
          followUp: at(2),
          by: 'hoda',
        })(work)
        .requests.find((r) => r.ref === late.ref)!;
    expect(isLate(log('call'))).toBe(false);
    expect(log('call').stage).toBe(late.stage);
    expect(log('call').lastContactAt).toBe(NOW);
    expect(log('note').lastContactAt).toBe(late.lastContactAt);
  });

  it('moves the records together', () => {
    const visit = VIEWINGS.find(
      (v) => v.state === 'scheduled' && requestOf(v.request).ack === 'complete',
    )!;
    const after = commands.recordAttendance(visit.ref, 'hoda')(work);
    expect(after.requests.find((r) => r.ref === visit.request)!.stage).toBe('viewed');
    const cancelled = commands.cancelViewing(visit.ref, ['سبب', 'A reason'], 'hoda')(work);
    expect(cancelled.requests.find((r) => r.ref === visit.request)!.stage).toBe('qualified');
    const general = REQUESTS.find((r) => r.stage === 'qualified' && r.property === null)!;
    const set = commands.schedule(general.ref, {
      property: PROPERTIES.find((p) => p.listing === 'published')!.ref,
      at: at(1),
      meet: ['هنا', 'Here'],
      person: 'tarek',
      by: 'hoda',
    })(work);
    // D-41: the seven days of BR-13 start here, however old the general request is.
    const linked = set.requests.find((r) => r.ref === general.ref)!;
    expect(linked.ack).toBe('pending');
    expect(daysFromToday(general.createdAt)).toBeLessThan(0);
    expect(daysFromToday(protectionEnds(linked)!)).toBe(7);
    const sold = commands.confirmDeal(DEALS.find((d) => d.ref.endsWith('18'))!.ref, 'noha')(work);
    const deal = sold.deals.find((d) => d.ref.endsWith('18'))!;
    expect(deal.stage).toBe('completed');
    expect(deal.lines.every((l) => l.state === 'pending')).toBe(true);
    expect(sold.properties.find((p) => p.ref === deal.property)!.listing).toBe('sold');
    expect(sold.requests.find((r) => r.ref === deal.request)!.stage).toBe('won');
    const ended = commands.endDeal(deal.ref, 'cancelled', ['سبب', 'A reason'], 'noha')(work);
    expect(ended.properties.find((p) => p.ref === deal.property)!.listing).toBe('published');
    expect(ended.requests.find((r) => r.ref === deal.request)!.stage).toBe('lost');
    // The work given in is never changed.
    expect(work.requests).toBe(REQUESTS);
    expect(daysFromToday(NOW)).toBe(0);
  });
});

describe('invented data stays out of the product', () => {
  it('has no design page in production', () => {
    const root = new URL('../app/staff/design/', import.meta.url);
    const pages = globSync('**/page.tsx', { cwd: root });
    expect(pages.length).toBeGreaterThanOrEqual(9);
    for (const page of pages) {
      expect(readFileSync(new URL(page.replaceAll('\\', '/'), root), 'utf8'), page).toContain(
        "if (process.env.APP_ENV === 'production') notFound();",
      );
    }
  });

  it('has no design page in the real menu', () => {
    for (const item of NAV.flatMap((group) => group.items)) {
      expect(item.href ?? '').not.toContain('/design');
    }
  });
});
