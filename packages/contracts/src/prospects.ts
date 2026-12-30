import { z } from 'zod';
import { toLatinDigits } from './digits';
import { FIELD_MESSAGES } from './messages';
import { egyptianMobile } from './phone';
import { createPropertyRequest, OPERATIONS } from './properties';

/** An owner we have heard of: named by a referrer, or found in an advert elsewhere. */
export const PROSPECT_KINDS = ['referral', 'thread'] as const;
export type ProspectKind = (typeof PROSPECT_KINDS)[number];
export const PROSPECT_STATES = [
  'new',
  'contacted',
  'agreed',
  'refused',
  'duplicate',
  'converted',
] as const;
export type ProspectState = (typeof PROSPECT_STATES)[number];
/** What talking to the owner led to. */
export const PROSPECT_OUTCOMES = ['contacted', 'agreed', 'refused'] as const;
export type ProspectOutcome = (typeof PROSPECT_OUTCOMES)[number];
export const PROSPECTS_PAGE_SIZE = 25;

const name = z.string().trim().min(2, FIELD_MESSAGES.TOO_SHORT).max(120, FIELD_MESSAGES.TOO_LONG);
const text = (min: number, max: number) =>
  z.string().trim().min(min, FIELD_MESSAGES.TOO_SHORT).max(max, FIELD_MESSAGES.TOO_LONG);
const code = z.string().min(1, FIELD_MESSAGES.CHOICE_REQUIRED).max(40);

export const referralRequest = z.object({
  name,
  phone: egyptianMobile,
  key: z.uuid(),
  privacyVersionId: z.uuid(),
  ownerName: name,
  ownerPhone: egyptianMobile,
  /** The specification asks the referrer to confirm that the owner knows. */
  ownerAware: z.literal(true),
  type: code,
  area: code,
  operation: z.enum(OPERATIONS, FIELD_MESSAGES.CHOICE_REQUIRED),
  areaM2: z
    .string()
    .transform((v) => toLatinDigits(v).trim())
    .pipe(z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, FIELD_MESSAGES.NUMBER_INVALID))
    .transform(Number)
    .pipe(z.number().positive(FIELD_MESSAGES.NUMBER_INVALID))
    .nullable(),
});

export const threadRequest = z.object({
  type: code,
  areaId: z.uuid(FIELD_MESSAGES.CHOICE_REQUIRED),
  /** The site or group where the advert was seen. */
  foundWhere: text(2, 200),
  /** Shown to staff as a link, so nothing but a web address. */
  link: z
    .url({ protocol: /^https?$/ })
    .max(1000)
    .nullable(),
  ownerName: name.nullable(),
  ownerPhone: egyptianMobile.nullable(),
  notes: text(1, 500).nullable(),
});
export const threadAdded = z.object({
  id: z.uuid(),
  /** Set when the number was already known, and the new record was closed as a repeat. */
  firstRef: z.string().nullable(),
});

export const prospect = z.object({
  id: z.uuid(),
  refNo: z.string(),
  state: z.enum(PROSPECT_STATES),
  version: z.number().int(),
  type: z.string(),
  typeCode: z.string(),
  areaId: z.uuid(),
  areaName: z.string(),
  operation: z.enum(OPERATIONS).nullable(),
  areaM2: z.number().nullable(),
  ownerName: z.string().nullable(),
  ownerPhone: z.string().nullable(),
  foundWhere: z.string().nullable(),
  link: z.string().nullable(),
  notes: z.string().nullable(),
  firstRef: z.string().nullable(),
  propertyId: z.uuid().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  referrer: z.object({ name: z.string().nullable(), phone: z.string().nullable() }).nullable(),
  can: z.object({ decide: z.boolean(), draft: z.boolean() }),
});
export type Prospect = z.infer<typeof prospect>;
export const prospectPage = z.object({ total: z.number().int(), items: z.array(prospect) });
export const prospectQuery = z.object({
  kind: z.enum(PROSPECT_KINDS),
  id: z.uuid().optional(),
  state: z.enum(['open', 'closed']).default('open'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const prospectOutcomeRequest = z.object({
  version: z.number().int().positive(),
  outcome: z.enum(PROSPECT_OUTCOMES),
});
export const prospectChanged = z.object({ id: z.uuid() });
/** A property added from a prospect. The database sets where it came from. */
export const draftFromProspectRequest = createPropertyRequest;
