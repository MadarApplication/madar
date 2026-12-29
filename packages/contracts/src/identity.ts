import { z } from 'zod';
import { toLatinDigits } from './digits';
import { FIELD_MESSAGES } from './messages';
import { PERMISSION_SCOPES } from './permissions';
import { egyptianMobile } from './phone';

export const otpPurpose = z.enum(['customer_login', 'staff_login']);
export type OtpPurpose = z.infer<typeof otpPurpose>;

export const sixDigits = z
  .string()
  .max(20)
  .transform((v) => toLatinDigits(v).replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, FIELD_MESSAGES.CODE_INVALID));

export const otpSendRequest = z.object({
  purpose: otpPurpose,
  phone: egyptianMobile,
  /** The privacy text the visitor agreed to. Required for customers (BR-64). */
  privacyVersionId: z.uuid().optional(),
});
export const otpSendResponse = z.object({
  challengeId: z.uuid(),
  expiresAt: z.iso.datetime({ offset: true }),
});

export const otpVerifyRequest = z.object({
  challengeId: z.uuid(),
  purpose: otpPurpose,
  phone: egyptianMobile,
  code: sixDigits,
});
/** `totp`: the person has an authenticator app. `totp_setup`: they must add one first. */
export const nextStep = z.enum(['done', 'totp', 'totp_setup']);
export const otpVerifyResponse = z.object({ next: nextStep });

export const totpSetupResponse = z.object({
  factorId: z.uuid(),
  secret: z.string(),
  uri: z.string(),
  /** A picture of `uri` for a phone camera. */
  qrCode: z.string().startsWith('data:image/svg+xml'),
});
export const totpVerifyRequest = z.object({ code: sixDigits, factorId: z.uuid().optional() });

export const me = z.object({
  accountId: z.uuid(),
  refNo: z.string(),
  kind: z.enum(['external', 'staff']),
  name: z.string().nullable(),
  phone: z.string(),
  secondFactor: z.boolean(),
  roles: z.array(z.string()),
  areas: z.array(z.string()),
  permissions: z.record(z.string(), z.enum(PERMISSION_SCOPES)),
});
export type Me = z.infer<typeof me>;
