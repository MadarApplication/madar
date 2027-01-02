import { z } from 'zod';
import { toLatinDigits } from './digits';
import { publicListing } from './listings';
import { FIELD_MESSAGES } from './messages';
import { egyptianMobile } from './phone';
import { OPERATIONS } from './properties';
import { segment } from './reference';

/** The stages of a request, in order (specification §1.3, decision D-38). */
export const LEAD_STAGES = [
  'new',
  'contacted',
  'qualified',
  'viewing_set',
  'viewed',
  'negotiating',
  'deal',
  'closed',
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
/** Why one was lost (D-39). Proposed list, waiting for the owner's own words. */
export const CLOSE_REASONS = [
  'no_answer',
  'price',
  'not_suitable',
  'found_elsewhere',
  'not_serious',
  'duplicate',
  'other',
] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];
export const LEAD_SOURCES = ['website', 'phone', 'whatsapp', 'walk_in'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const CONTACT_KINDS = ['call', 'whatsapp', 'visit', 'note'] as const;
/** How a coordinator may complete an acknowledgment (BR-16). */
export const STAFF_ACK_METHODS = ['staff_whatsapp', 'coordinator_phone', 'paper'] as const;
export const LEADS_PAGE_SIZE = 25;

const name = z.string().trim().min(2, FIELD_MESSAGES.TOO_SHORT).max(120, FIELD_MESSAGES.TOO_LONG);
const optionalText = (max: number) =>
  z.string().trim().min(1, FIELD_MESSAGES.TOO_SHORT).max(max, FIELD_MESSAGES.TOO_LONG).nullable();
const sentence = z
  .string()
  .trim()
  .min(3, FIELD_MESSAGES.TOO_SHORT)
  .max(500, FIELD_MESSAGES.TOO_LONG);
/** Square metres as typed, with either kind of digits. */
const area = z
  .string()
  .transform((v) => toLatinDigits(v).trim())
  .pipe(z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, FIELD_MESSAGES.NUMBER_INVALID))
  .transform(Number)
  .pipe(z.number().positive(FIELD_MESSAGES.NUMBER_INVALID))
  .nullable();
const piastres = z
  .string()
  .regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID)
  .nullable();

/** What the visitor reads before they agree (BR-47, BR-53). Amounts are piastres. */
export const disclosure = z.object({
  operation: z.enum(OPERATIONS),
  rate: z.string(),
  rateLine: z.string(),
  vatLine: z.string(),
  base: z.string(),
  commission: z.string(),
  vat: z.string(),
  total: z.string(),
  statement: z.string(),
  body: z.string(),
  policyVersion: z.number().int(),
  contentVersion: z.number().int(),
  hash: z.string(),
});
export type Disclosure = z.infer<typeof disclosure>;
export const disclosureResponse = z.object({ disclosure: disclosure.nullable() });

/** What a deal costs, as the policy in force says it (BR-53). VAT is null until it is decided (D-04). */
export const publicTerms = z.object({
  terms: z
    .object({
      saleRate: z.string(),
      rentMonths: z.string(),
      vatRate: z.string().nullable(),
      vatMode: z.string().nullable(),
    })
    .nullable(),
});

const sender = {
  name,
  phone: egyptianMobile,
  /** One per filled form, so that pressing twice sends once. */
  key: z.uuid(),
};
export const viewingRequest = z.object({
  ...sender,
  privacyVersionId: z.uuid(),
  disclosureHash: z.string().max(64),
  /** BR-51: the person says they knew the property before. */
  priorKnowledge: sentence.nullable(),
});
const wishes = {
  operation: z.enum(OPERATIONS),
  segment,
  types: z.array(z.string().max(40)).max(10),
  areas: z.array(z.string().max(40)).max(10),
  minArea: area,
  maxArea: area,
  budget: piastres,
  activity: optionalText(200),
  start: optionalText(100),
};
export const generalRequest = z.object({ ...sender, privacyVersionId: z.uuid(), ...wishes });
export const submitted = z.object({ received: z.literal(true) });

/** A request that reached the team by phone or in person. */
export const manualLead = z.object({
  name,
  phone: egyptianMobile,
  source: z.enum(['phone', 'whatsapp', 'walk_in']),
  /** BR-64: the privacy policy was read to them. */
  informed: z.boolean(),
  listingRef: z.string().trim().max(20).nullable(),
  ...wishes,
});

const when = z.iso.datetime({ offset: true });
export const leadRow = z.object({
  id: z.uuid(),
  refNo: z.string(),
  kind: z.enum(['listing', 'request']),
  name: z.string(),
  phone: z.string().nullable(),
  source: z.enum(LEAD_SOURCES),
  stage: z.enum(LEAD_STAGES),
  areaName: z.string().nullable(),
  segment: segment.nullable(),
  operation: z.enum(OPERATIONS).nullable(),
  assigneeId: z.uuid().nullable(),
  assignee: z.string().nullable(),
  nextFollowUp: z.string().nullable(),
  ack: z.enum(['pending', 'completed']).nullable(),
  createdAt: when,
  lastContactAt: when.nullable(),
});
export type LeadRow = z.infer<typeof leadRow>;
export const leadPage = z.object({ total: z.number().int(), leads: z.array(leadRow) });
export const leadQuery = z.object({
  state: z.enum(['open', 'closed']).default('open'),
  mine: z.enum(['0', '1']).default('0'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const lead = leadRow.extend({
  version: z.number().int(),
  /** `won`: its deal completed (D-81). Nobody chooses it. */
  closeReason: z.enum([...CLOSE_REASONS, 'won']).nullable(),
  verifiedAt: when.nullable(),
  /** The name we already had for this number, which the form did not change. */
  knownName: z.string().nullable(),
  listing: publicListing.nullable(),
  request: z
    .object({
      types: z.array(z.string()),
      areas: z.array(z.string()),
      minArea: z.number().nullable(),
      maxArea: z.number().nullable(),
      budget: z.string().nullable(),
      activity: z.string().nullable(),
      start: z.string().nullable(),
    })
    .nullable(),
  acknowledgment: z
    .object({
      refNo: z.string(),
      state: z.enum(['pending', 'completed']),
      body: z.string(),
      method: z.enum(['whatsapp_reply', ...STAFF_ACK_METHODS]).nullable(),
      note: z.string().nullable(),
      at: when,
      message: z.string().nullable(),
    })
    .nullable(),
  protection: z
    .object({
      state: z.enum(['provisional', 'active', 'lapsed', 'expired', 'removed']),
      startsAt: when,
      endsAt: when,
      provisionalUntil: when,
    })
    .nullable(),
  priorKnowledge: z
    .object({
      statement: z.string(),
      state: z.enum(['pending', 'accepted', 'refused']),
      reason: z.string().nullable(),
    })
    .nullable(),
  activities: z.array(
    z.object({
      id: z.number().int(),
      kind: z.enum([
        ...CONTACT_KINDS,
        'stage',
        'assigned',
        'repeat',
        'asked_time',
        'chose_time',
        'client_cancelled',
        'owner_times',
        'owner_agreed_initially',
        'owner_negotiating',
        'owner_no_agreement',
      ]),
      body: z.string().nullable(),
      at: when,
      by: z.string().nullable(),
    }),
  ),
  can: z.object({
    write: z.boolean(),
    qualify: z.boolean(),
    assign: z.boolean(),
    completeAck: z.boolean(),
    sendAck: z.boolean(),
    decideClaim: z.boolean(),
  }),
});
export type Lead = z.infer<typeof lead>;

export const activityRequest = z.object({
  kind: z.enum(CONTACT_KINDS),
  body: optionalText(1000),
  followUp: z.iso.date().nullable(),
});
export const qualifyRequest = z.object({ version: z.number().int(), note: optionalText(1000) });
export const closeRequest = z.object({
  version: z.number().int(),
  reason: z.enum(CLOSE_REASONS),
  note: optionalText(1000),
});
export const assignRequest = z.object({ staffId: z.uuid() });
export const completeAckRequest = z.object({ method: z.enum(STAFF_ACK_METHODS), note: sentence });
export const claimDecisionRequest = z.object({ accept: z.boolean(), reason: sentence });
export const leadChanged = z.object({ id: z.uuid() });
export const assignees = z.object({
  people: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export const handOverRequest = z.object({ to: z.uuid() });
export const handedOver = z.object({
  id: z.uuid(),
  moved: z.number().int(),
  deals: z.number().int(),
});
