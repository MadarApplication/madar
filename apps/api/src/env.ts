import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');

const schema = z
  .object({
    APP_ENV: z.enum(['development', 'staging', 'production']),
    PUBLIC_BASE_URL: z.url().transform((u) => new URL(u).origin),
    STAFF_BASE_URL: z.url().transform((u) => new URL(u).origin),
    SUPABASE_URL: z.url(),
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    SUPABASE_SECRET_KEY: z.string().min(1),
    OTP_HMAC_KEY: secret,
    OTP_HMAC_KEY_ID: z.string().min(1),
    SMS_PROVIDER: z.enum(['log']),
    SMS_PART_COST_PIASTRES: z.coerce.number().int().positive(),
    /** Host and port of ClamAV. Without a scanner every new file stays closed. */
    SCANNER_ADDRESS: z
      .string()
      .regex(/^[a-z0-9.]+:\d+$/)
      .optional(),
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.PUBLIC_BASE_URL === env.STAFF_BASE_URL) {
      fail('STAFF_BASE_URL', 'staff and public sites must not share a hostname (ADR-014)');
    }
    if (env.APP_ENV !== 'development') {
      // `log` prints login codes. No real provider exists until decision D-20.
      if (env.SMS_PROVIDER === 'log') fail('SMS_PROVIDER', 'log is for development only');
      // Files would travel unencrypted. The deployed scanner is a container bound to the Worker.
      if (env.SCANNER_ADDRESS) fail('SCANNER_ADDRESS', 'an address is for development only');
      return;
    }
    const isLocal = (host: string | undefined) => ['127.0.0.1', 'localhost'].includes(host ?? '');
    if (!isLocal(new URL(env.SUPABASE_URL).hostname)) {
      fail('SUPABASE_URL', 'development must use a local Supabase');
    }
    if (env.SCANNER_ADDRESS && !isLocal(env.SCANNER_ADDRESS.split(':')[0])) {
      fail('SCANNER_ADDRESS', 'development must use a local scanner');
    }
  });

export type Env = z.infer<typeof schema>;

export function readEnv(raw: unknown): Env {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  // Names and reasons only. Values may be secrets.
  const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid configuration. ${problems.join('; ')}`);
}
