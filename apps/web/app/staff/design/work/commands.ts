import type {
  ActivityKind,
  AreaKey,
  Deal,
  LogLine,
  OpenStage,
  Operation,
  Pair,
  PersonKey,
  Property,
  PropertyType,
  Source,
  Viewing,
  Work,
  WorkRequest,
} from './model';
import { NOW } from './time';

/**
 * What the buttons of the demo do. Each takes the work as it is and returns the work after it, in
 * this browser only. In the product each one is a call to the API, which checks the rules again.
 */
type Change = (work: Work) => Work;

const change = <Row extends { ref: string }>(rows: Row[], ref: string, to: (row: Row) => Row) =>
  rows.map((row) => (row.ref === ref ? to(row) : row));
const line = (by: PersonKey | null, ar: string, en: string): LogLine => ({
  at: NOW,
  by,
  text: [ar, en],
});
const onRequest =
  (ref: string, to: (r: WorkRequest) => WorkRequest): Change =>
  (w) => ({ ...w, requests: change(w.requests, ref, to) });
const onDeal =
  (ref: string, to: (d: Deal) => Deal): Change =>
  (w) => ({ ...w, deals: change(w.deals, ref, to) });
const onProperty =
  (ref: string, to: (p: Property) => Property): Change =>
  (w) => ({ ...w, properties: change(w.properties, ref, to) });

export const assign =
  (refs: string[], to: PersonKey, toName: Pair, by: PersonKey): Change =>
  (w) => ({
    ...w,
    requests: w.requests.map((r) =>
      refs.includes(r.ref)
        ? {
            ...r,
            assignee: to,
            log: [line(by, `اتسلّم لـ${toName[0]}`, `Handed to ${toName[1]}`), ...r.log],
          }
        : r,
    ),
  });

export const moveTo = (
  ref: string,
  stage: OpenStage,
  { note, followUp, by }: { note: string; followUp: string; by: PersonKey },
) =>
  onRequest(ref, (r) => ({
    ...r,
    stage,
    followUpAt: followUp,
    lastContactAt: NOW,
    qualifiedAt: stage === 'qualified' ? NOW : r.qualifiedAt,
    log: [line(by, note, note), ...r.log],
  }));

/** Something was said or done, and the stage stays as it is. */
export const recordActivity = (
  ref: string,
  {
    kind,
    kindName,
    note,
    followUp,
    by,
  }: { kind: ActivityKind; kindName: Pair; note: string; followUp: string; by: PersonKey },
) =>
  onRequest(ref, (r) => ({
    ...r,
    followUpAt: followUp,
    // A note is for the team. The client was not contacted.
    lastContactAt: kind === 'note' ? r.lastContactAt : NOW,
    log: [line(by, `${kindName[0]}: ${note}`, `${kindName[1]}: ${note}`), ...r.log],
  }));

export const closeRequest = (ref: string, because: Pair, by: PersonKey) =>
  onRequest(ref, (r) => ({
    ...r,
    stage: 'lost',
    lostBecause: because,
    followUpAt: null,
    log: [line(by, `اتقفل: ${because[0]}`, `Closed: ${because[1]}`), ...r.log],
  }));

export const completeAck = (ref: string, how: Pair, by: PersonKey) =>
  onRequest(ref, (r) => ({
    ...r,
    ack: 'complete',
    log: [line(by, `الإقرار اكتمل: ${how[0]}`, `Acknowledgment completed: ${how[1]}`), ...r.log],
  }));

export interface NewRequest {
  activity: string;
  client: string;
  phone: string;
  op: Operation;
  type: PropertyType;
  area: AreaKey;
  size: number;
  budget: string;
  source: Source;
  assignee: PersonKey;
}
export const addRequest =
  (form: NewRequest, by: PersonKey): Change =>
  (w) => ({
    ...w,
    requests: [
      {
        ...form,
        ref: `DEMO-RQ-2026-${String(501 + w.requests.length - 68).padStart(6, '0')}`,
        activity: [form.activity, form.activity],
        client: [form.client, form.client],
        property: null,
        listingAt: null,
        stage: 'new',
        lostBecause: null,
        ack: 'none',
        createdAt: NOW,
        qualifiedAt: null,
        lastContactAt: null,
        followUpAt: NOW,
        log: [
          line(null, 'اتوزع حسب المنطقة', 'Assigned by area'),
          line(by, 'الطلب اتسجل بإيد الموظف', 'Entered by hand'),
        ],
      },
      ...w.requests,
    ],
  });

export const schedule =
  (
    ref: string,
    visit: { property: string; at: string; meet: Pair; person: PersonKey; by: PersonKey },
  ): Change =>
  (w) => ({
    ...w,
    viewings: [
      ...w.viewings,
      {
        ref: `DEMO-VW-2026-${String(200 + w.viewings.length).padStart(6, '0')}`,
        request: ref,
        property: visit.property,
        at: visit.at,
        by: visit.person,
        meet: visit.meet,
        state: 'scheduled',
        cancelledBecause: null,
      },
    ],
    requests: change(w.requests, ref, (r) => ({
      ...r,
      stage: 'scheduled',
      property: visit.property,
      // A general request becomes a request on a listing here, so the acknowledgment and the
      // protection start here (proposed, D-41).
      listingAt: r.listingAt ?? NOW,
      ack: r.ack === 'none' ? 'pending' : r.ack,
      followUpAt: visit.at,
      log: [line(visit.by, 'اتحددت معاينة', 'A viewing was set'), ...r.log],
    })),
  });

export const reschedule =
  (ref: string, to: string, by: PersonKey): Change =>
  (w) => {
    const viewing = w.viewings.find((v) => v.ref === ref);
    return {
      ...w,
      viewings: change(w.viewings, ref, (v) => ({ ...v, at: to })),
      requests: change(w.requests, viewing?.request ?? '', (r) => ({
        ...r,
        followUpAt: to,
        log: [line(by, 'ميعاد المعاينة اتغيّر', 'The viewing was moved'), ...r.log],
      })),
    };
  };

/** Proposed: with no viewing left, the request goes back to "qualified". */
export const cancelViewing =
  (ref: string, because: Pair, by: PersonKey): Change =>
  (w) => {
    const viewing = w.viewings.find((v) => v.ref === ref);
    return {
      ...w,
      viewings: change(w.viewings, ref, (v) => ({
        ...v,
        state: 'cancelled',
        cancelledBecause: because,
      })),
      requests: change(w.requests, viewing?.request ?? '', (r) => ({
        ...r,
        stage: r.stage === 'scheduled' ? 'qualified' : r.stage,
        followUpAt: NOW,
        log: [
          line(by, `المعاينة اتلغت: ${because[0]}`, `The viewing was cancelled: ${because[1]}`),
          ...r.log,
        ],
      })),
    };
  };

export const recordAttendance =
  (ref: string, by: PersonKey): Change =>
  (w) => {
    const viewing = w.viewings.find((v) => v.ref === ref);
    return {
      ...w,
      viewings: change(w.viewings, ref, (v): Viewing => ({ ...v, state: 'attended' })),
      requests: change(w.requests, viewing?.request ?? '', (r) => ({
        ...r,
        stage: r.stage === 'scheduled' ? 'viewed' : r.stage,
        lastContactAt: NOW,
        followUpAt: NOW,
        log: [
          line(by, 'المعاينة تمت بكود الحضور', 'The viewing took place, with the attendance code'),
          ...r.log,
        ],
      })),
    };
  };

/** BR-58: completion takes the listing off the site. The request closes as won. */
export const confirmDeal =
  (ref: string, by: PersonKey): Change =>
  (w) => {
    const deal = w.deals.find((d) => d.ref === ref);
    if (!deal) return w;
    return {
      ...w,
      deals: change(w.deals, ref, (d) => ({
        ...d,
        stage: 'completed',
        confirmed: { by, at: NOW },
        endedAt: NOW,
        lines: d.lines.map((l) => ({ ...l, state: 'pending' })),
      })),
      properties: change(w.properties, deal.property, (p) => ({
        ...p,
        listing: deal.op === 'sale' ? 'sold' : 'rented',
      })),
      requests: change(w.requests, deal.request, (r) => ({
        ...r,
        stage: 'won',
        followUpAt: null,
        log: [line(by, 'الصفقة اكتملت', 'The deal was completed'), ...r.log],
      })),
    };
  };
export const startDocumentation = (ref: string) =>
  onDeal(ref, (d) => ({ ...d, stage: 'documentation' }));
/** The property is free again, and the request closes with the same reason. */
export const endDeal =
  (ref: string, stage: 'cancelled' | 'not_completed', because: Pair, by: PersonKey): Change =>
  (w) => {
    const deal = w.deals.find((d) => d.ref === ref);
    if (!deal) return w;
    const next = closeRequest(deal.request, because, by)(w);
    return {
      ...next,
      deals: change(next.deals, ref, (d) => ({
        ...d,
        stage,
        endedAt: NOW,
        endedBecause: because,
        lines: d.lines.map((l) => ({ ...l, state: 'cancelled' })),
      })),
      properties: change(next.properties, deal.property, (p) => ({ ...p, listing: 'published' })),
    };
  };

export const approveSecond = (ref: string, by: PersonKey) =>
  onProperty(ref, (p) => ({ ...p, state: 'verified', second: { by, at: NOW } }));
export const sendBack = (ref: string, because: string) =>
  onProperty(ref, (p) => ({
    ...p,
    state: 'returned',
    first: null,
    returned: [because, because],
  }));
export const publish = (ref: string) => onProperty(ref, (p) => ({ ...p, listing: 'published' }));
