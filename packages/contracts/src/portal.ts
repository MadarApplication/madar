import { z } from 'zod';
import { toLatinDigits } from './digits';
import { FIELD_MESSAGES } from './messages';
import { segment } from './reference';
import { OPERATIONS } from './properties';
import { VIEWING_STATES } from './viewings';

/** The client portal (R2). What a person reads about their own requests and viewings. */
const at = z.iso.datetime({ offset: true });

export const CLIENT_TYPES = ['company', 'individual'] as const;
export const OWNER_ANSWERS = ['agreed_initially', 'negotiating', 'no_agreement'] as const;
const source = z.enum(['website', 'phone', 'whatsapp', 'walk_in']);

export const CLIENT_STATUSES = ['review', 'ready', 'viewing', 'progress', 'closed'] as const;

export const clientRequest = z.object({
  id: z.uuid(),
  refNo: z.string(),
  createdAt: at,
  status: z.enum(CLIENT_STATUSES),
  /** Null for a general request, which has no listing yet. */
  property: z.string().nullable(),
  /** Null when the listing is no longer public. */
  slug: z.string().nullable(),
  request: z
    .object({
      operation: z.enum(OPERATIONS),
      segment,
      types: z.array(z.string()),
      areas: z.array(z.string()),
      minAreaM2: z.number().nullable(),
      maxAreaM2: z.number().nullable(),
      budgetPiastres: z.number().nullable(),
      activity: z.string().nullable(),
      start: z.string().nullable(),
    })
    .nullable(),
  /** BR-21: everything an owner is told about this request. Null when no owner sees it. */
  ownerSees: z
    .object({ clientType: z.enum(CLIENT_TYPES), activity: z.string(), source })
    .nullable(),
  /** When the owner was told who they are, at claim time (BR-63). */
  identityRevealedAt: at.nullable(),
  ackPending: z.boolean(),
  proposal: z.object({ id: z.uuid(), meetingPoint: z.string(), times: z.array(at) }).nullable(),
  canAskTime: z.boolean(),
  askedTime: z.boolean(),
});
export type ClientRequest = z.infer<typeof clientRequest>;

export const clientViewing = z.object({
  id: z.uuid(),
  refNo: z.string(),
  version: z.number().int(),
  property: z.string(),
  slug: z.string().nullable(),
  startsAt: at,
  meetingPoint: z.string(),
  state: z.enum(VIEWING_STATES),
  canCancel: z.boolean(),
  ackPending: z.boolean(),
  /** The client's own attendance code (BR-18), while the viewing stands. */
  code: z.string().nullable(),
});
export type ClientViewing = z.infer<typeof clientViewing>;

export const clientPortal = z.object({
  requests: z.array(clientRequest),
  viewings: z.array(clientViewing),
});

export type ClientPortal = z.infer<typeof clientPortal>;

export const chooseTimeRequest = z.object({ startsAt: at });
export const clientCancelRequest = z.object({ version: z.number().int() });

/** What staff write for the owner (D-127). Never the client's own words, and no telephone number. */
export const ownerReleaseRequest = z.object({
  clientType: z.enum(CLIENT_TYPES),
  activity: z
    .string()
    .trim()
    .min(2, FIELD_MESSAGES.TOO_SHORT)
    .max(200, FIELD_MESSAGES.TOO_LONG)
    .refine((v) => !/\d{7}/.test(toLatinDigits(v).replaceAll(/[\s.-]/g, '')), {
      message: FIELD_MESSAGES.NO_PHONE,
    }),
});

// The owner portal. Nothing here names a client or says how much they have.
const offerState = z.enum(['reserved', 'published', 'unpublished']);
export const ownerProperty = z.object({
  id: z.uuid(),
  refNo: z.string(),
  title: z.string(),
  parts: z.array(z.object({ name: z.string(), areaM2: z.number(), inDeal: z.boolean() })),
  offers: z.array(
    z.object({
      refNo: z.string(),
      /** Null for the whole property. */
      name: z.string().nullable(),
      operation: z.enum(OPERATIONS),
      price: z.string().nullable(),
      areaM2: z.number(),
      state: offerState,
      /** Shares a part with another offer, so the two are alternatives (BR-28). */
      shared: z.boolean(),
    }),
  ),
});
export type OwnerProperty = z.infer<typeof ownerProperty>;

export const ownerRequest = z.object({
  id: z.uuid(),
  refNo: z.string(),
  property: z.string(),
  clientType: z.enum(CLIENT_TYPES),
  activity: z.string(),
  source,
  stage: z.enum([
    'new',
    'contacted',
    'qualified',
    'viewing_set',
    'viewed',
    'negotiating',
    'deal',
    'closed',
  ]),
  viewing: z
    .object({
      id: z.uuid(),
      startsAt: at,
      state: z.enum(VIEWING_STATES),
      answer: z.enum(OWNER_ANSWERS).nullable(),
    })
    .nullable(),
  /** The owner's own times that staff have not yet offered. */
  sentTimes: z.array(at).nullable(),
  canSendTimes: z.boolean(),
});
export type OwnerRequest = z.infer<typeof ownerRequest>;

export const ownerPortal = z.object({
  properties: z.array(ownerProperty),
  requests: z.array(ownerRequest),
  protections: z.array(
    z.object({
      refNo: z.string(),
      property: z.string(),
      startsAt: at,
      endsAt: at,
      state: z.enum(['provisional', 'active', 'expired']),
      /** A deal in progress with this client. */
      deal: z.string().nullable(),
    }),
  ),
  agreements: z.array(
    z.object({
      refNo: z.string(),
      operation: z.enum(OPERATIONS),
      /** Null: every property of this owner. */
      property: z.string().nullable(),
      startsAt: at,
      endsAt: at,
      state: z.enum(['active', 'revoked', 'voided', 'expired']),
      /** What was agreed to. Null where it is a signed paper. */
      text: z.string().nullable(),
    }),
  ),
});
export type OwnerPortal = z.infer<typeof ownerPortal>;

export const ownerFeedbackRequest = z.object({ answer: z.enum(OWNER_ANSWERS) });
