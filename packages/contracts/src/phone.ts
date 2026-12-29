import { z } from 'zod';
import { toLatinDigits } from './digits';
import { FIELD_MESSAGES } from './messages';

/** Returns +201XXXXXXXXX, or null when the text is not an Egyptian mobile number. */
export function normalizeEgyptianMobile(input: string): string | null {
  // Copied numbers often carry spaces, dashes and invisible direction marks.
  const compact = toLatinDigits(input).replace(
    /[\s\-().\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    '',
  );
  const match = /^(?:\+20|0020|20|0)?(1[0125]\d{8})$/.exec(compact);
  return match ? `+20${match[1]}` : null;
}

export const egyptianMobile = z
  .string()
  .max(40)
  .transform((value, ctx) => {
    const phone = normalizeEgyptianMobile(value);
    if (phone) return phone;
    ctx.addIssue({ code: 'custom', message: FIELD_MESSAGES.PHONE_INVALID });
    return z.NEVER;
  });
