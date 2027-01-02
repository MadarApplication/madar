import { z } from 'zod';
import { DEAL_STAGES } from './deals';
import { ownerAddPropertyRequest } from './owner-property';
import { egyptianMobile } from './phone';
import { CLIENT_TYPES } from './portal';
import { OPERATIONS } from './properties';

/** The broker portal (R2, spec 2.3). BR-36: no client, no budget, no offer. */
const at = z.iso.datetime({ offset: true });

/** The owner's form, and the owner the broker represents (BR-35). */
export const brokerAddPropertyRequest = ownerAddPropertyRequest.safeExtend({
  ownerPhone: egyptianMobile,
  /** The broker says the owner expects Madar's message. */
  ownerInformed: z.literal(true),
});
export type BrokerAddProperty = z.input<typeof brokerAddPropertyRequest>;

/** No id: not taken here, and nothing of it is kept. The team has to look at it (D-151). */
export const brokerPropertyAdded = z.object({ id: z.uuid().nullable() });

export const BROKER_REPRESENTATION_STATES = ['waiting', 'confirmed', 'declined', 'ended'] as const;

export const brokerPortal = z.object({
  name: z.string().nullable(),
  properties: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      title: z.string(),
      /** As the broker typed it. Null for one the team entered. */
      name: z.string().nullable(),
      representation: z.enum(BROKER_REPRESENTATION_STATES),
      /** Null once the owner refused or the representation ended, with the counts. */
      state: z.enum(['received', 'checking', 'needs_more', 'verified']).nullable(),
      published: z.boolean(),
      version: z.number().int(),
      photos: z.number().int().nullable(),
      papers: z.number().int().nullable(),
      canUpload: z.boolean(),
      canSplit: z.boolean(),
    }),
  ),
  /** Interest in their own units, without who is asking. */
  requests: z.array(
    z.object({
      refNo: z.string(),
      property: z.string(),
      clientType: z.enum(CLIENT_TYPES),
      activity: z.string(),
      stage: z.string(),
    }),
  ),
  deals: z.array(
    z.object({
      refNo: z.string(),
      property: z.string(),
      operation: z.enum(OPERATIONS),
      stage: z.enum(DEAL_STAGES),
    }),
  ),
});
export type BrokerPortal = z.infer<typeof brokerPortal>;

export const REFERRAL_STATES = ['received', 'following', 'agreed', 'added', 'closed'] as const;

export const myReferrals = z.object({
  /** A registered broker, with every page of the broker portal. */
  broker: z.boolean(),
  referrals: z.array(
    z.object({
      refNo: z.string(),
      type: z.string(),
      area: z.string(),
      operation: z.enum(OPERATIONS).nullable(),
      createdAt: at,
      state: z.enum(REFERRAL_STATES),
    }),
  ),
});
export type MyReferrals = z.infer<typeof myReferrals>;

/** What waits for the owner's yes or no: who asks, and the kind and area of the property. */
export const ownerRepresentations = z.object({
  requests: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      brokerName: z.string(),
      property: z.string(),
      at,
    }),
  ),
});
export type OwnerRepresentations = z.infer<typeof ownerRepresentations>;

export const representationCode = z.object({ challengeId: z.uuid(), expiresAt: at });

/** A yes carries the code sent to the owner's number. A no needs none (BR-35). */
export const representationAnswer = z.discriminatedUnion('agree', [
  z.object({
    agree: z.literal(true),
    challengeId: z.uuid(),
    code: z.string().regex(/^\d{6}$/),
  }),
  z.object({ agree: z.literal(false) }),
]);
export const representationAnswered = z.object({ id: z.uuid() });
