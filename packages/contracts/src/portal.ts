import { z } from 'zod';
import { segment } from './reference';
import { OPERATIONS } from './properties';
import { VIEWING_STATES } from './viewings';

/** The client portal (R2). What a person reads about their own requests and viewings. */
const at = z.iso.datetime({ offset: true });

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
    .object({
      activity: z.string().nullable(),
      source: z.enum(['website', 'phone', 'whatsapp', 'walk_in']),
    })
    .nullable(),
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
