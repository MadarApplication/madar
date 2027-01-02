import { z } from 'zod';

/** A person's own data, and its anonymising on request (Law 151/2020). */
export const ERASURE_BLOCKERS = [
  'STAFF',
  'OPEN_LEAD',
  'LIVE_PROTECTION',
  'OPEN_DEAL',
  'OPEN_MONEY',
  'LIVE_AGREEMENT',
  'OPEN_CONSENT',
  'OPEN_REFERRAL',
  'LIVE_LISTING',
  'PENDING_VERIFICATION',
  'OPEN_CLAIM',
  'OPEN_OBJECTION',
] as const;
export type ErasureBlocker = (typeof ERASURE_BLOCKERS)[number];

export const ERASED_COUNTS = ['requests', 'properties', 'messages'] as const;
export const KEPT_COUNTS = [
  'acknowledgments',
  'notes',
  'agreements',
  'roleRequests',
  'identityPapers',
  'deals',
  'evidenceMessages',
  'agreedTexts',
  'priorKnowledge',
  'ownerChecks',
  'codesSent',
  'stops',
  'completionReports',
  'identityReveals',
  'accessNotes',
] as const;

export const PRIVACY_STATES = ['pending', 'erased', 'refused'] as const;
export type PrivacyState = (typeof PRIVACY_STATES)[number];

const state = z.enum(PRIVACY_STATES);
const at = z.iso.datetime({ offset: true });
const count = z.number().int().min(0);

export const myPrivacy = z.object({
  request: z
    .object({ refNo: z.string(), requestedAt: at, state, reason: z.string().nullable() })
    .nullable(),
});
export type MyPrivacy = z.infer<typeof myPrivacy>;

/** The person's own copy. Its parts are listed in the database function that builds it. */
export const myData = z.record(z.string(), z.unknown());

export const privacyQuery = z.object({
  state: z.enum(['open', 'decided']).default('open'),
  page: z.coerce.number().int().min(1).default(1),
});

export const privacyPage = z.object({
  total: z.number().int(),
  requests: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      /** Null once the person was anonymised. */
      name: z.string().nullable(),
      phone: z.string().nullable(),
      requestedAt: at,
      state,
    }),
  ),
});
export type PrivacyPage = z.infer<typeof privacyPage>;

const counts = <T extends readonly [string, ...string[]]>(keys: T) =>
  z.object(Object.fromEntries(keys.map((k) => [k, count])) as Record<T[number], typeof count>);

export const privacyView = z.object({
  id: z.uuid(),
  refNo: z.string(),
  requestedAt: at,
  state,
  name: z.string().nullable(),
  phone: z.string().nullable(),
  blockers: z.array(z.enum(ERASURE_BLOCKERS)),
  preview: z.object({ erased: counts(ERASED_COUNTS), kept: counts(KEPT_COUNTS) }).nullable(),
  decision: z.object({ reason: z.string().nullable(), at, by: z.string() }).nullable(),
});
export type PrivacyView = z.infer<typeof privacyView>;

export const privacyDecision = z
  .object({
    verdict: z.enum(['erased', 'refused']),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.verdict !== 'refused' || (v.reason?.length ?? 0) >= 3, {
    path: ['reason'],
    message: 'اكتب سبب الرفض',
  });
