import { z } from 'zod';
import { toLatinDigits } from './digits';
import { FIELD_MESSAGES } from './messages';
import { SITE_ACCESS_PROBLEMS, siteAccess } from './site-access';

export const VIEWING_STATES = ['scheduled', 'attended', 'cancelled'] as const;
/** Why one did not happen (D-40). Proposed list, waiting for the owner's own words (D-39). */
export const VIEWING_CANCEL_REASONS = [
  'client_no_show',
  'client_cancelled',
  'owner_unavailable',
  'property_unavailable',
  'other',
] as const;

/** A day and a time as they read on a clock in Cairo, whatever the clock of the sender says. */
const when = {
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, FIELD_MESSAGES.CHOICE_REQUIRED),
  /** A public place, never the address: it goes to the client by message. */
  meetingPoint: z
    .string()
    .trim()
    .min(3, FIELD_MESSAGES.TOO_SHORT)
    .max(200, FIELD_MESSAGES.TOO_LONG),
};
export const scheduleViewingRequest = z.object({
  ...when,
  /** Only for a general request, which the first viewing ties to a listing (D-41). */
  listingRef: z.string().trim().max(20).nullable(),
});
export const changeViewingRequest = z.object({ ...when, version: z.number().int() });
export const cancelViewingRequest = z.object({
  version: z.number().int(),
  reason: z.enum(VIEWING_CANCEL_REASONS),
  note: z.string().trim().min(1).max(500, FIELD_MESSAGES.TOO_LONG).nullable(),
});
export const attendanceRequest = z.object({
  code: z
    .string()
    .transform((v) => toLatinDigits(v).trim())
    .pipe(z.string().regex(/^\d{6}$/, FIELD_MESSAGES.CODE_INVALID)),
  /** How the visit was let in when the owner's permission did not cover it (D-145). */
  exception: z.string().trim().max(500, FIELD_MESSAGES.TOO_LONG).optional(),
});

export const viewing = z.object({
  id: z.uuid(),
  refNo: z.string(),
  leadId: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  startsAt: z.iso.datetime({ offset: true }),
  meetingPoint: z.string(),
  state: z.enum(VIEWING_STATES),
  cancelReason: z.enum([...VIEWING_CANCEL_REASONS, 'lead_closed']).nullable(),
  cancelNote: z.string().nullable(),
  version: z.number().int(),
  triesLeft: z.number().int(),
  ack: z.enum(['pending', 'completed']).nullable(),
  property: z.string(),
  assignee: z.string().nullable(),
  /** False when the listing is no longer public. */
  listed: z.boolean(),
  /** The day has come, so attendance can be recorded. */
  due: z.boolean(),
  /** How the visit was let in, where the owner's permission did not cover it. */
  exceptionNote: z.string().nullable(),
});
export type Viewing = z.infer<typeof viewing>;

export const viewingsQuery = z.object({
  from: z.iso.date(),
  days: z.coerce.number().int().min(1).max(31).default(7),
});
export const viewingsWeek = z.object({
  today: z.iso.date(),
  /** Past ones without attendance, and today's whose acknowledgment is pending. */
  waiting: z.array(viewing),
  viewings: z.array(viewing),
});
/** Times the owner can do, with no words: staff add the place (D-129). */
export const ownerTimesRequest = z.object({
  times: z
    .array(z.object({ date: when.date, time: when.time }))
    .min(1)
    .max(5),
});

/** Times for the client to pick from in the portal. */
export const proposeViewingRequest = z.object({
  times: z
    .array(z.object({ date: when.date, time: when.time }))
    .min(1)
    .max(5),
  meetingPoint: when.meetingPoint,
});

export const leadViewings = z.object({
  viewings: z.array(viewing),
  /** Waiting for the client to choose. */
  proposal: z
    .object({ times: z.array(z.iso.datetime({ offset: true })), meetingPoint: z.string() })
    .nullable(),
  /** Times the owner sent that were not offered yet. */
  ownerTimes: z.array(z.iso.datetime({ offset: true })).nullable(),
  /** What the owner is told about this request, once staff wrote it. */
  release: z
    .object({ clientType: z.enum(['company', 'individual']), activity: z.string() })
    .nullable(),
  /** The owner's permission, for whoever sets or attends the viewing. */
  siteAccess: siteAccess.extend({ problem: z.enum(SITE_ACCESS_PROBLEMS).nullable() }).nullable(),
  can: z.object({
    release: z.boolean(),
    schedule: z.boolean(),
    propose: z.boolean(),
    change: z.boolean(),
    attend: z.boolean(),
    needsListing: z.boolean(),
  }),
});
export const viewingChanged = z.object({ id: z.uuid() });
export type LeadViewings = z.infer<typeof leadViewings>;
