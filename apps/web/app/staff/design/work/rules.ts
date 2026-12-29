import {
  type Deal,
  type OpenStage,
  type PersonKey,
  type Property,
  type Stage,
  STAGES,
  type Viewing,
  type WorkRequest,
} from './model';
import { addDays, addMonths, dayKey, daysFromToday, NOW } from './time';

/**
 * The rules that the demo shows. In the product the server decides and sends its answer, so the
 * screens only take "allowed" or "blocked, because". Those marked "proposed" are not in the
 * specification: see D-38 to D-41 in document 03.
 */
export const isOpen = (r: WorkRequest) => r.stage !== 'won' && r.stage !== 'lost';
export const isLate = (r: WorkRequest) =>
  isOpen(r) && r.followUpAt !== null && daysFromToday(r.followUpAt) < 0;

/** Why a request cannot move to a stage. */
export type MoveBlock =
  | { rule: 'same' }
  | { rule: 'back' }
  /** Proposed: one step at a time. */
  | { rule: 'step'; next: OpenStage }
  | { rule: 'assignee' }
  /** BR-17. */
  | { rule: 'ack' }
  /** BR-22: a deal comes from a documented agreement, not from moving a card. */
  | { rule: 'agreement' };

export function whyNotMove(r: WorkRequest, to: OpenStage): MoveBlock | null {
  const from = STAGES.indexOf(r.stage as OpenStage);
  const target = STAGES.indexOf(to);
  if (target === from) return { rule: 'same' };
  if (from < 0 || target < from) return { rule: 'back' };
  if (to === 'deal') return { rule: 'agreement' };
  if (target > from + 1) return { rule: 'step', next: STAGES[from + 1]! };
  if (r.assignee === null) return { rule: 'assignee' };
  if (to === 'viewed' && r.ack !== 'complete') return { rule: 'ack' };
  return null;
}
export const nextStage = (stage: Stage): OpenStage | undefined =>
  STAGES[STAGES.indexOf(stage as OpenStage) + 1];

/**
 * BR-13 and BR-14: 12 months from the first interaction with the listing, whenever the
 * acknowledgment was completed, and 7 days while it is pending.
 */
export function protectionEnds({ ack, listingAt }: WorkRequest): string | null {
  if (listingAt === null || ack === 'none') return null;
  return ack === 'complete' ? addMonths(listingAt, 12) : addDays(listingAt, 7);
}

/** The day has come and nobody recorded the attendance. Not a stored state (proposed). */
export const needsAttendance = (v: Viewing) =>
  v.state === 'scheduled' && v.at < NOW && dayKey(v.at) !== dayKey(NOW);
/** From the day of the viewing on (proposed). */
export const canRecordAttendance = (v: Viewing) =>
  v.state === 'scheduled' && daysFromToday(v.at) <= 0;

export type DealBlock =
  | 'contract'
  | 'payment'
  /** BR-24. */
  | 'own-deal'
  | 'stage';
export function whyNotConfirm(d: Deal, me: PersonKey): DealBlock | null {
  if (d.stage !== 'documentation') return 'stage';
  if (d.versions.length === 0) return 'contract';
  if (!d.payment) return 'payment';
  return d.runBy === me ? 'own-deal' : null;
}
/** BR-25. */
export const canCancel = (d: Deal) =>
  (d.stage === 'preliminary' || d.stage === 'documentation') && d.approved === null;

/** BR-29 and BR-73: two reviewers, and neither of them added the property. */
export const whyNotSecondReview = (p: Property, me: PersonKey): 'added' | 'first' | null =>
  p.added.by === me ? 'added' : p.first?.by === me ? 'first' : null;

export const dealValue = (d: Deal) => d.versions.at(-1)?.value ?? d.agreed;

/** The six proofs of a deal, in order. The names are in `names.ts`. */
export const DEAL_PROOFS = [
  'ack',
  'protection',
  'viewing',
  'contract',
  'payment',
  'approval',
] as const;
export type DealProof = (typeof DEAL_PROOFS)[number];
export function provenInDeal(d: Deal, r: WorkRequest, viewings: Viewing[]): DealProof[] {
  const has: Record<DealProof, boolean> = {
    ack: r.ack === 'complete',
    protection: r.ack === 'complete',
    viewing: viewings.some((v) => v.request === r.ref && v.state === 'attended'),
    contract: d.versions.length > 0,
    payment: d.payment !== null,
    approval: d.approved !== null,
  };
  return DEAL_PROOFS.filter((p) => has[p]);
}

export const PROPERTY_PROOFS = ['data', 'title', 'first', 'second', 'consent'] as const;
export type PropertyProof = (typeof PROPERTY_PROOFS)[number];
export function provenInProperty(p: Property): PropertyProof[] {
  const has: Record<PropertyProof, boolean> = {
    data: p.state !== 'draft',
    title: p.titleAt !== null && p.state !== 'returned',
    first: p.first !== null,
    second: p.second !== null,
    consent: p.consent === 'agreed',
  };
  return PROPERTY_PROOFS.filter((x) => has[x]);
}
