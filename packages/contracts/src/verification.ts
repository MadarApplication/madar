import { z } from 'zod';
import { toLatinDigits } from './digits';
import { documentView } from './documents';

/** BR-04: the external roles that need a paper. A seeker's proof is the phone itself. */
export const REQUESTABLE_ROLES = ['broker', 'referrer'] as const;
export const VERIFICATION_SUBJECTS = [...REQUESTABLE_ROLES, 'company'] as const;
export type VerificationSubject = (typeof VERIFICATION_SUBJECTS)[number];

/** BR-01. */
export const COMPANY_CAPACITIES = ['representative', 'owner', 'employee'] as const;

export const VERIFICATION_STATES = ['pending', 'verified', 'rejected', 'expired'] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

const name = z.string().trim().min(2, 'اكتب الاسم كامل').max(120, 'الاسم طويل');
/** Numbers as printed on a paper: Arabic digits, spaces and dashes are accepted. */
const digits = (pattern: RegExp, message: string) =>
  z
    .string()
    .transform((v) => toLatinDigits(v).replace(/[\s-]/g, ''))
    .pipe(z.string().regex(pattern, message));

export const roleRequest = z
  .object({
    role: z.enum(REQUESTABLE_ROLES),
    name,
    registrationNo: z.string().trim().max(40, 'الرقم طويل').optional(),
  })
  .refine((v) => (v.role === 'broker') === Boolean(v.registrationNo), {
    path: ['registrationNo'],
    message: 'اكتب رقم القيد في سجل السماسرة',
  });

export const companyRequest = z.object({
  name,
  registerNo: digits(/^\d{1,15}$/, 'رقم السجل التجاري أرقام بس'),
  taxCardNo: digits(/^\d{9}$/, 'رقم البطاقة الضريبية 9 أرقام'),
  capacity: z.enum(COMPANY_CAPACITIES),
});

const state = z.enum(VERIFICATION_STATES);

export const myAccount = z.object({
  phone: z.string(),
  roles: z.array(
    z.object({ role: z.enum(REQUESTABLE_ROLES), state, reason: z.string().nullable() }),
  ),
  companies: z.array(
    z.object({
      name: z.string(),
      registerNo: z.string(),
      capacity: z.enum(COMPANY_CAPACITIES),
      state,
      reason: z.string().nullable(),
    }),
  ),
});
export type MyAccount = z.infer<typeof myAccount>;

export const verificationQuery = z.object({
  state: z.enum(['open', 'decided']).default('open'),
  page: z.coerce.number().int().min(1).default(1),
});

export const verificationPage = z.object({
  total: z.number().int(),
  requests: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      subject: z.enum(VERIFICATION_SUBJECTS),
      name: z.string(),
      requestedAt: z.iso.datetime({ offset: true }),
      state,
    }),
  ),
});
export type VerificationPage = z.infer<typeof verificationPage>;

export const verificationView = z.object({
  id: z.uuid(),
  refNo: z.string(),
  subject: z.enum(VERIFICATION_SUBJECTS),
  name: z.string(),
  /** Null once the person was anonymised. */
  phone: z.string().nullable(),
  registrationNo: z.string().nullable(),
  requestedAt: z.iso.datetime({ offset: true }),
  state,
  company: z
    .object({
      refNo: z.string(),
      /** A request for this company was approved, so the record shows what its papers said. */
      confirmed: z.boolean(),
      recordName: z.string(),
      registerNo: z.string(),
      taxCardNo: z.string(),
      recordTaxCardNo: z.string(),
      capacity: z.enum(COMPANY_CAPACITIES),
      otherPeople: z.number().int(),
    })
    .nullable(),
  decision: z
    .object({
      verdict: z.enum(['approved', 'rejected']),
      reason: z.string().nullable(),
      expiresOn: z.iso.date().nullable(),
      at: z.iso.datetime({ offset: true }),
      by: z.string(),
    })
    .nullable(),
  required: z.array(
    z.enum(['commercial_register', 'tax_card', 'broker_registration', 'national_id']),
  ),
  documents: z.array(documentView),
});
export type VerificationView = z.infer<typeof verificationView>;

export const verificationDecision = z
  .object({
    verdict: z.enum(['approved', 'rejected']),
    reason: z.string().trim().max(300).optional(),
    expiresOn: z.iso.date().optional(),
    /** The papers the reviewer saw. An approval of anything else is refused. */
    documentIds: z.array(z.uuid()).max(10).default([]),
  })
  .refine((v) => v.verdict !== 'rejected' || (v.reason?.length ?? 0) >= 3, {
    path: ['reason'],
    message: 'اكتب سبب الرفض',
  });
