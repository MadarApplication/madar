import { z } from 'zod';
import { toLatinDigits } from './digits';
import { FIELD_MESSAGES } from './messages';
import { egyptianMobile } from './phone';
import { OPERATIONS } from './properties';

/** The four states of BR-70. A question that waits for its reply is told apart. */
export const CONSENT_STATES = ['not_requested', 'agreed', 'verbal', 'refused'] as const;
export type ConsentState = (typeof CONSENT_STATES)[number];
export const REPRESENTATION_STATES = ['sent', 'confirmed', 'declined', 'superseded'] as const;
/** `revoked`: the owner took it back. `voided`: it was never valid (D-01 decides the difference). */
export const AGREEMENT_ENDS = ['revoked', 'voided'] as const;
export type AgreementEnd = (typeof AGREEMENT_ENDS)[number];

const at = z.iso.datetime({ offset: true });
const text = (min: number, max: number) =>
  z.string().trim().min(min, FIELD_MESSAGES.TOO_SHORT).max(max, FIELD_MESSAGES.TOO_LONG);
const operation = z.enum(OPERATIONS);

export const sendConsentRequest = z.object({ operation });
export const recordAnswerRequest = z.object({
  operation,
  answer: z.enum(['verbal', 'refused'], FIELD_MESSAGES.CHOICE_REQUIRED),
  note: text(3, 500),
});
/** The rate as the paper states it: per cent for a sale, months of rent for a lease. */
export const paperAgreementRequest = z
  .object({
    operation,
    documentId: z.uuid(FIELD_MESSAGES.CHOICE_REQUIRED),
    rate: z
      .string()
      .transform((v) => toLatinDigits(v).trim())
      .pipe(z.string().regex(/^\d{1,2}(\.\d{1,4})?$/, FIELD_MESSAGES.NUMBER_INVALID)),
    endsOn: z.iso.date(FIELD_MESSAGES.CHOICE_REQUIRED),
    allProperties: z.boolean(),
  })
  .refine((v) => Number(v.rate) > 0 && Number(v.rate) <= (v.operation === 'sale' ? 10 : 12), {
    path: ['rate'],
    message: FIELD_MESSAGES.NUMBER_INVALID,
  });
export const endAgreementRequest = z.object({
  kind: z.enum(AGREEMENT_ENDS, FIELD_MESSAGES.CHOICE_REQUIRED),
  reason: text(3, 500),
});
export const representationRequest = z.object({
  name: text(2, 120),
  phone: egyptianMobile,
  registrationNo: text(2, 60),
});
export const brokerTermsRequest = z.object({
  representationId: z.uuid(),
  acceptedBy: text(2, 120),
  evidence: text(3, 500),
});
export const ownerCheckRequest = z.object({
  confirmed: z.boolean(),
  note: text(3, 500).nullable(),
});
export const consentChanged = z.object({ id: z.uuid() });

export const propertyConsent = z.object({
  can: z.object({ request: z.boolean(), manage: z.boolean(), check: z.boolean() }),
  ownerProblem: z.enum(['OWNER_MISSING', 'OWNER_IS_STAFF']).nullable(),
  stopped: z.boolean(),
  sameNumber: z.number().int(),
  source: z.string(),
  operations: z.array(
    z.object({
      operation,
      state: z.enum(CONSENT_STATES),
      /** What the owner would be asked. Null while a price, the tax, the term or the wording is missing. */
      terms: z.string().nullable(),
      waiting: z.object({ at, by: z.string(), delivery: z.string() }).nullable(),
      last: z.object({ at, by: z.string(), note: z.string().nullable() }).nullable(),
      agreement: z
        .object({
          id: z.uuid(),
          refNo: z.string(),
          rate: z.string(),
          startsAt: at,
          endsAt: at,
          allProperties: z.boolean(),
          channel: z.enum(['whatsapp', 'paper']),
          rateChanged: z.boolean(),
        })
        .nullable(),
    }),
  ),
  papers: z.array(z.object({ id: z.uuid(), refNo: z.string() })),
  representation: z
    .object({
      id: z.uuid(),
      refNo: z.string(),
      brokerName: z.string(),
      brokerPhone: z.string().nullable(),
      registrationNo: z.string(),
      state: z.enum(REPRESENTATION_STATES),
      at,
      answeredAt: at.nullable(),
      terms: z
        .object({
          id: z.uuid(),
          refNo: z.string(),
          rate: z.string(),
          acceptedBy: z.string(),
          acceptedAt: at,
        })
        .nullable(),
    })
    .nullable(),
  checks: z.array(
    z.object({ confirmed: z.boolean(), note: z.string().nullable(), by: z.string(), at }),
  ),
});
export type PropertyConsent = z.infer<typeof propertyConsent>;
