import { z } from 'zod';
import { FIELD_MESSAGES } from './messages';

/** Objections, outside completion reports and claims (BR-19, BR-63). */
export const OBJECTION_STATES = ['open', 'kept', 'removed'] as const;
export const CLAIM_STATES = ['open', 'withdrawn'] as const;
export const CLAIM_EVIDENCE = ['acknowledgment', 'attendance', 'message'] as const;

const at = z.iso.datetime({ offset: true });
const text = (max: number) =>
  z.string().trim().min(3, FIELD_MESSAGES.REASON_REQUIRED).max(max, FIELD_MESSAGES.TOO_LONG);

export const objectionRequest = z.object({ reason: text(500) });
export const completionReportRequest = z.object({ details: text(1000) });
export const decideObjectionRequest = z.object({ remove: z.boolean(), reason: text(500) });
export const disputeReasonRequest = z.object({ reason: text(500) });
export const openClaimRequest = z.object({
  requestNo: z.string().trim().min(1, FIELD_MESSAGES.REASON_REQUIRED).max(40),
  reportId: z.uuid().nullable(),
  reason: text(1000),
});
export const disputeChanged = z.object({ id: z.uuid() });

/** What an owner sent, what became of it, and who a claimed client is where that was revealed. */
export const ownerDisputes = z.object({
  objections: z.array(
    z.object({ refNo: z.string(), property: z.string(), state: z.enum(OBJECTION_STATES), at }),
  ),
  reports: z.array(
    z.object({
      propertyId: z.uuid(),
      property: z.string(),
      at,
      state: z.enum(['received', 'reviewed']),
    }),
  ),
  reveals: z.array(
    z.object({
      claimRef: z.string(),
      property: z.string(),
      name: z.string(),
      phone: z.string(),
      acknowledgedAt: at.nullable(),
      attendedAt: at.nullable(),
      revealedAt: at,
    }),
  ),
});
export type OwnerDisputes = z.infer<typeof ownerDisputes>;

export const disputes = z.object({
  objections: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      leadId: z.uuid(),
      requestNo: z.string(),
      client: z.string(),
      propertyRef: z.string(),
      reason: z.string(),
      at,
      state: z.enum(OBJECTION_STATES),
      decisionReason: z.string().nullable(),
      decidedBy: z.string().nullable(),
    }),
  ),
  /** Only those nobody has dealt with. */
  reports: z.array(
    z.object({
      id: z.uuid(),
      propertyRef: z.string(),
      property: z.string(),
      details: z.string(),
      at,
      requests: z.array(z.object({ requestNo: z.string(), client: z.string() })),
    }),
  ),
  claims: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      leadId: z.uuid(),
      requestNo: z.string(),
      client: z.string(),
      propertyRef: z.string(),
      reason: z.string(),
      fromReport: z.boolean(),
      state: z.enum(CLAIM_STATES),
      openedBy: z.string().nullable(),
      openedAt: at,
      withdrawnBy: z.string().nullable(),
      withdrawReason: z.string().nullable(),
      evidence: z.array(z.object({ kind: z.enum(CLAIM_EVIDENCE), at })),
      revealedAt: at.nullable(),
      canWithdraw: z.boolean(),
      canReveal: z.boolean(),
      /** The owner on the property today agreed to a text that allows the reveal. */
      clause: z.boolean(),
    }),
  ),
  can: z.object({ decide: z.boolean(), open: z.boolean() }),
});
export type Disputes = z.infer<typeof disputes>;
