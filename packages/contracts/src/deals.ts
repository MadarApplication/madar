import { z } from 'zod';
import { FIELD_MESSAGES } from './messages';
import { OPERATIONS } from './properties';

/** BR-23. */
export const DEAL_STAGES = [
  'preliminary',
  'documentation',
  'completed',
  'not_completed',
  'cancelled',
] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
export const DEAL_CAPACITIES = ['client', 'owner', 'broker'] as const;
export const AGREEMENT_CHANNELS = ['whatsapp', 'email', 'other'] as const;
export const DEALS_PAGE_SIZE = 25;

const when = z.iso.datetime({ offset: true });
const day = z.iso.date(FIELD_MESSAGES.CHOICE_REQUIRED);
const sentence = (min: number, max: number) =>
  z.string().trim().min(min, FIELD_MESSAGES.TOO_SHORT).max(max, FIELD_MESSAGES.TOO_LONG);

/** BR-22: the value, the length of a lease, both approvals, and a document or a message. */
export const agreementRequest = z
  .object({
    /** Piastres as text. */
    value: z.string().regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID),
    months: z
      .number({ error: FIELD_MESSAGES.COUNT_INVALID })
      .int(FIELD_MESSAGES.COUNT_INVALID)
      .min(1, FIELD_MESSAGES.COUNT_INVALID)
      .max(600, FIELD_MESSAGES.COUNT_INVALID)
      .nullable(),
    clientAgreedOn: day,
    ownerAgreedOn: day,
    documentId: z.uuid().nullable(),
    messageChannel: z.enum(AGREEMENT_CHANNELS).nullable(),
    messageOn: day.nullable(),
    messageText: sentence(10, 2000).nullable(),
  })
  .refine((v) => (v.documentId === null) !== (v.messageText === null), {
    path: ['messageText'],
    message: FIELD_MESSAGES.CHOICE_REQUIRED,
  })
  .refine((v) => (v.messageText === null) === (v.messageOn === null && v.messageChannel === null), {
    path: ['messageOn'],
    message: FIELD_MESSAGES.CHOICE_REQUIRED,
  });
export type AgreementRequest = z.infer<typeof agreementRequest>;

export const createDealRequest = z.object({ agreementId: z.uuid() });
export const moveDealRequest = z.object({ version: z.number().int() });
export const endDealRequest = z.object({ version: z.number().int(), reason: sentence(3, 500) });

/** BR-43, BR-45: one uploaded version of the contract, with the value read on it. */
export const contractVersionRequest = z.object({
  version: z.number().int(),
  documentId: z.uuid(FIELD_MESSAGES.CHOICE_REQUIRED),
  /** Piastres as text: the final price of a sale, or the rent of one month. */
  value: z.string().regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID),
  valueReviewed: z.boolean(),
  /** The last day of a lease; null for a sale. */
  endsOn: day.nullable(),
  sessionNote: sentence(3, 500).nullable(),
});
export type ContractVersionRequest = z.infer<typeof contractVersionRequest>;
export const paymentProofRequest = z.object({
  version: z.number().int(),
  documentId: z.uuid(FIELD_MESSAGES.CHOICE_REQUIRED),
  /** Piastres as text (D-83). */
  amount: z.string().regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID),
  paidOn: day,
});
/** The contract version that the person saw, so that a newer one is not confirmed unseen. */
export const confirmCompletionRequest = z.object({
  version: z.number().int(),
  contractVersionId: z.uuid(),
});
export const earlyTerminationRequest = z.object({
  version: z.number().int(),
  on: day,
  reason: sentence(3, 500),
});

export const CONFIRM_BLOCKS = [
  'runs_deal',
  'reviewed_value',
  'credited',
  'no_contract',
  'no_payment',
] as const;

export const LINE_STATES = [
  'expected',
  'awaiting_approval',
  'due',
  'partly_collected',
  'collected',
  'cancelled',
] as const;
/** Why the caller cannot act on a line now, so that the screen says it instead of failing. */
export const LINE_BLOCKS = [
  'participant',
  'finance_available',
  'needs_settlement',
  'not_awaiting',
  'not_due',
  'no_vat',
  'prior_knowledge',
] as const;
/** D-03. */
export const SETTLEMENT_DECISIONS = ['keep', 'collect', 'refund', 'cancel'] as const;
export const RECEIPT_KINDS = ['receipt', 'reversal', 'refund'] as const;
export const COMMISSION_TABS = [
  'approval',
  'collection',
  'settlement',
  'money_back',
  'all',
] as const;
export type CommissionTab = (typeof COMMISSION_TABS)[number];
export const NO_LINE_REASONS = [
  'no_proof',
  'no_rate_seen',
  'prior_knowledge',
  'client_not_from_madar',
  'no_agreement',
  'agreement_void',
  'no_terms',
  'no_rent_fee',
  'deal_ended',
  'settlement',
] as const;

/** Piastres as text. */
const money = z.string().regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID);

/** BR-40: the approver says both, with the contract in view. */
export const approveLineRequest = z.object({
  version: z.number().int(),
  contractVersionId: z.uuid(),
  sessionConfirmed: z.boolean(),
  clauseConfirmed: z.boolean(),
});
/** BR-54, BR-55. */
export const receiptRequest = z.object({
  contractVersionId: z.uuid(),
  amount: money,
  paidOn: day,
  method: sentence(2, 60),
  invoiceNo: sentence(1, 60),
  documentId: z.uuid(FIELD_MESSAGES.CHOICE_REQUIRED),
});
export type ReceiptRequest = z.infer<typeof receiptRequest>;
export const reversalRequest = z.object({ reason: sentence(3, 500) });
export const moneyBackDecision = z.object({ approve: z.boolean() });
export const settlementRequest = z.object({
  version: z.number().int(),
  decision: z.enum(SETTLEMENT_DECISIONS),
  reason: sentence(3, 500),
});
export const commissionQuery = z.object({
  tab: z.enum(COMMISSION_TABS).default('approval'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const commissionPage = z.object({
  total: z.number().int(),
  lines: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      dealId: z.uuid(),
      dealRef: z.string(),
      capacity: z.enum(DEAL_CAPACITIES),
      state: z.enum(LINE_STATES),
      needsSettlement: z.boolean(),
      moneyBack: z.boolean(),
      gross: z.string().nullable(),
      collected: z.string(),
      updatedAt: when,
    }),
  ),
});

export const dealRow = z.object({
  id: z.uuid(),
  refNo: z.string(),
  stage: z.enum(DEAL_STAGES),
  operation: z.enum(OPERATIONS),
  propertyId: z.uuid(),
  propertyRef: z.string(),
  areaName: z.string(),
  whole: z.boolean(),
  scopeName: z.string().nullable(),
  client: z.string(),
  value: z.string().nullable(),
  months: z.number().int().nullable(),
  ownerId: z.uuid(),
  owner: z.string(),
  createdAt: when,
});
export type DealRow = z.infer<typeof dealRow>;
export const dealPage = z.object({ total: z.number().int(), deals: z.array(dealRow) });
export const dealQuery = z.object({
  state: z.enum(['open', 'ended']).default('open'),
  mine: z.enum(['0', '1']).default('0'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const agreement = z.object({
  id: z.uuid(),
  value: z.string(),
  months: z.number().int().nullable(),
  clientAgreedOn: z.iso.date(),
  ownerAgreedOn: z.iso.date(),
  documentId: z.uuid().nullable(),
  messageChannel: z.enum(AGREEMENT_CHANNELS).nullable(),
  messageOn: z.iso.date().nullable(),
  messageText: z.string().nullable(),
  recordedBy: z.string(),
  recordedAt: when,
});
export type Agreement = z.infer<typeof agreement>;

export const deal = dealRow.extend({
  version: z.number().int(),
  leadId: z.uuid(),
  endReason: z.string().nullable(),
  endedAt: when.nullable(),
  agreement: agreement.nullable(),
  parties: z.array(
    z.object({
      capacity: z.enum(DEAL_CAPACITIES),
      name: z.string().nullable(),
      /** What Madar held about them when the deal was made. */
      evidence: z.object({
        acknowledgment: z.string().optional(),
        protection: z.object({ startsAt: when, endsAt: when }).optional(),
        agreement: z.string().optional(),
        representation: z.string().optional(),
        terms: z.string().optional(),
      }),
      /** What happened after the deal was made. The snapshot above never changes. */
      since: z.object({
        acknowledgment: z.string().optional(),
        priorKnowledge: z.enum(['pending', 'accepted', 'refused']).optional(),
      }),
      sourceStaff: z.string().nullable(),
      closerStaff: z.string().nullable(),
    }),
  ),
  parts: z.array(
    z.object({ name: z.string(), locked: z.boolean(), until: z.iso.date().nullable() }),
  ),
  history: z.array(
    z.object({
      from: z.enum(DEAL_STAGES).nullable(),
      to: z.enum(DEAL_STAGES),
      by: z.string(),
      owner: z.string(),
      reason: z.string().nullable(),
      at: when,
    }),
  ),
  contracts: z.array(
    z.object({
      id: z.uuid(),
      no: z.number().int(),
      value: z.string(),
      endsOn: z.iso.date().nullable(),
      sessionNote: z.string().nullable(),
      documentId: z.uuid(),
      reviewedBy: z.string(),
      at: when,
    }),
  ),
  payment: z
    .object({
      documentId: z.uuid(),
      by: z.string(),
      at: when,
      amount: z.string(),
      paidOn: z.iso.date(),
    })
    .nullable(),
  confirmedBy: z.string().nullable(),
  leaseUntil: z.iso.date().nullable(),
  terminatedOn: z.iso.date().nullable(),
  terminationReason: z.string().nullable(),
  commission: z.array(
    z.object({
      capacity: z.enum(DEAL_CAPACITIES),
      /** Why this party has no line, or why its line was cancelled. */
      reason: z.enum(NO_LINE_REASONS).nullable(),
      state: z.enum(LINE_STATES).nullable(),
      evidence: z.object({
        acknowledgment: z.string().optional(),
        agreement: z.string().optional(),
        terms: z.string().optional(),
      }),
      /** Null without `commission.read`, or without a line. */
      line: z
        .object({
          id: z.uuid(),
          version: z.number().int(),
          refNo: z.string(),
          rate: z.string(),
          rateKind: z.enum(['fraction', 'months']),
          net: z.string().nullable(),
          vat: z.string().nullable(),
          gross: z.string().nullable(),
          collected: z.string(),
          contractVersionId: z.uuid().nullable(),
          needsSettlement: z.boolean(),
          /** While it waits for a decision: what the evidence says now; null if nothing is owed. */
          proposed: z.object({ gross: z.string().nullable() }).nullable(),
          approvedBy: z.string().nullable(),
          receipts: z.array(
            z.object({
              id: z.uuid(),
              refNo: z.string(),
              kind: z.enum(RECEIPT_KINDS),
              amount: z.string(),
              paidOn: z.iso.date(),
              method: z.string().nullable(),
              invoiceNo: z.string().nullable(),
              documentId: z.uuid().nullable(),
              by: z.string(),
              canReverse: z.boolean(),
            }),
          ),
          requests: z.array(
            z.object({
              id: z.uuid(),
              kind: z.enum(['reversal', 'refund']),
              amount: z.string(),
              reason: z.string(),
              by: z.string(),
              canDecide: z.boolean(),
            }),
          ),
          can: z.object({
            approve: z.boolean(),
            approveBlock: z.enum(LINE_BLOCKS).nullable(),
            receipt: z.boolean(),
            receiptBlock: z.enum(LINE_BLOCKS).nullable(),
            settle: z.array(z.enum(SETTLEMENT_DECISIONS)),
          }),
          history: z.array(
            z.object({
              at: when,
              cause: z.string(),
              state: z.enum(LINE_STATES),
              net: z.string().nullable(),
              gross: z.string().nullable(),
            }),
          ),
        })
        .nullable(),
    }),
  ),
  can: z.object({
    document: z.boolean(),
    end: z.boolean(),
    contract: z.boolean(),
    payment: z.boolean(),
    confirm: z.boolean(),
    confirmBlock: z.enum(CONFIRM_BLOCKS).nullable(),
    terminate: z.boolean(),
  }),
});
export type Deal = z.infer<typeof deal>;

export const leadDeals = z.object({
  operation: z.enum(OPERATIONS).nullable(),
  canRecord: z.boolean(),
  agreements: z.array(agreement.extend({ dealId: z.uuid().nullable(), canOpenDeal: z.boolean() })),
  deals: z.array(dealRow),
});
export type LeadDeals = z.infer<typeof leadDeals>;

export const dealChanged = z.object({ id: z.uuid() });
