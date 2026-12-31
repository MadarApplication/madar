import { z } from 'zod';
import { DEAL_CAPACITIES, RECEIPT_KINDS } from './deals';
import { FIELD_MESSAGES } from './messages';

const day = z.iso.date(FIELD_MESSAGES.CHOICE_REQUIRED);
const count = z.number().int();
/** Piastres as text; may be negative. */
const amount = z.string();

/** Specification 1.3: what staff enter against a deal. A referrer is paid nothing (BR-34). */
export const COST_KINDS = ['advertising', 'transport', 'incentive', 'other'] as const;

export const dealCostRequest = z.object({
  kind: z.enum(COST_KINDS),
  amount: z.string().regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID),
  note: z
    .string()
    .trim()
    .min(2, FIELD_MESSAGES.TOO_SHORT)
    .max(300, FIELD_MESSAGES.TOO_LONG)
    .nullable(),
});
export const costReversalRequest = z.object({
  reason: z.string().trim().min(3, FIELD_MESSAGES.TOO_SHORT).max(300, FIELD_MESSAGES.TOO_LONG),
});

export const dealEconomics = z.object({
  /** Net commission of the lines that stand; null while none has an amount. */
  revenue: amount.nullable(),
  unpriced: count,
  /** Including VAT: it is not compared with the net figures. */
  collected: amount,
  costTotal: amount,
  contribution: amount.nullable(),
  costs: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(COST_KINDS),
      amount,
      note: z.string().nullable(),
      by: z.string(),
      at: z.iso.datetime({ offset: true }),
      reversal: z.boolean(),
      canReverse: z.boolean(),
    }),
  ),
  canWrite: z.boolean(),
});
export type DealEconomics = z.infer<typeof dealEconomics>;

export const salesQuery = z.object({ from: day, to: day });

const measures = {
  verified: count,
  qualified: count,
  viewings: count,
  deals: count,
  requests: count,
};
export const salesReport = z.object({
  /** Only the caller's own work is counted. */
  mine: z.boolean(),
  people: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      open: count,
      overdue: count,
      upcoming: count,
      ...measures,
    }),
  ),
  areas: z.array(
    z.object({
      id: z.uuid().nullable(),
      code: z.string().nullable(),
      name: z.string().nullable(),
      ...measures,
    }),
  ),
  totals: z.object(measures),
  cohort: z.object({ requests: count, completed: count }),
  daysToClose: z.object({ average: z.number().nullable(), median: z.number().nullable() }),
  money: z
    .object({
      expectedNet: amount,
      unpriced: count,
      reapproval: count,
      uncollectedGross: amount,
      collectedGross: amount,
    })
    .nullable(),
  /** Only for the whole team over one calendar month. */
  adverts: z
    .object({
      spend: amount.nullable(),
      costPerDeal: amount.nullable(),
      areas: z.array(
        z.object({ id: z.uuid(), code: z.string(), name: z.string(), amount: amount.nullable() }),
      ),
      canWrite: z.boolean(),
    })
    .nullable(),
});
export type SalesReport = z.infer<typeof salesReport>;

export const adSpendRequest = z.object({
  /** The first day of the month. */
  month: day,
  areaId: z.uuid(),
  amount: z.string().regex(/^(0|[1-9]\d{0,14})$/, FIELD_MESSAGES.PRICE_INVALID),
});

export const incentiveQuery = z.object({ month: day });
/** D-12: facts only. Nothing here is a percentage or a sum owed to anyone. */
export const incentiveData = z.object({
  money: z.array(
    z.object({
      paidOn: z.iso.date(),
      recordedOn: z.iso.date(),
      receiptNo: z.string(),
      kind: z.enum(RECEIPT_KINDS),
      amount,
      lineNo: z.string(),
      dealNo: z.string(),
      capacity: z.enum(DEAL_CAPACITIES),
      lineNet: amount.nullable(),
      lineVat: amount.nullable(),
      lineGross: amount.nullable(),
      source: z.string(),
      sourceStaff: z.string().nullable(),
      addedBy: z.string().nullable(),
      closer: z.string().nullable(),
      ownerConsentBy: z.string().nullable(),
    }),
  ),
  published: z.array(
    z.object({
      propertyNo: z.string(),
      publishedOn: z.iso.date(),
      source: z.string(),
      sourceStaff: z.string().nullable(),
      addedBy: z.string().nullable(),
    }),
  ),
});
export type IncentiveData = z.infer<typeof incentiveData>;
