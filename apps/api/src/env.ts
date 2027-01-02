import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');

const local = (host: string | undefined) => ['127.0.0.1', 'localhost'].includes(host ?? '');

/** What the API and the background worker both need. */
const shared = {
  APP_ENV: z.enum(['development', 'staging', 'production']),
  SUPABASE_URL: z.url(),
  SUPABASE_SECRET_KEY: z.string().min(1),
  /**
   * `log` prints messages, login codes included, instead of sending them. Never in production; in
   * staging only for the numbers in `MESSAGE_ALLOW_LIST` (D-116).
   */
  WHATSAPP_PROVIDER: z.enum(['log', 'meta']),
  /** Counted against the daily budget for every message, until Meta's real prices are known. */
  WHATSAPP_COST_PIASTRES: z.coerce.number().int().positive(),
  META_PHONE_NUMBER_ID: z.string().regex(/^\d+$/).optional(),
  META_ACCESS_TOKEN: z.string().min(1).optional(),
  EMAIL_PROVIDER: z.enum(['log', 'resend']),
  /** The sender, for example `Madar <no-reply@example.com>`. Its domain is verified at Resend. */
  EMAIL_FROM: z.string().min(3).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  /**
   * Phones and addresses, separated by commas, that a real provider may reach outside production.
   * The preview and the tests use made-up numbers, and those belong to strangers.
   */
  MESSAGE_ALLOW_LIST: z
    .string()
    .transform((list) => list.split(',').map((entry) => entry.trim()))
    .pipe(z.array(z.string().regex(/^(\+[1-9]\d{7,14}|[^@\s]+@[^@\s]+)$/)).min(1))
    .optional(),
  /** Host and port of ClamAV. Without a scanner every new file stays closed. */
  SCANNER_ADDRESS: z
    .string()
    .regex(/^[a-z0-9.]+:\d+$/)
    .optional(),
};
const sharedSchema = z.object(shared);
type Shared = z.infer<typeof sharedSchema>;
type Fail = (path: string, message: string) => void;

function requireAll(env: object, names: string[], fail: Fail) {
  const values = env as Record<string, unknown>;
  for (const name of names) if (!values[name]) fail(name, 'is needed by the chosen provider');
}

function checkShared(env: Shared, fail: Fail) {
  if (env.WHATSAPP_PROVIDER === 'meta')
    requireAll(env, ['META_PHONE_NUMBER_ID', 'META_ACCESS_TOKEN'], fail);
  if (env.EMAIL_PROVIDER === 'resend') requireAll(env, ['EMAIL_FROM', 'RESEND_API_KEY'], fail);
  const real = env.WHATSAPP_PROVIDER !== 'log' || env.EMAIL_PROVIDER !== 'log';
  if (env.APP_ENV === 'production') {
    if (env.MESSAGE_ALLOW_LIST) fail('MESSAGE_ALLOW_LIST', 'is not for production');
  } else if (real) requireAll(env, ['MESSAGE_ALLOW_LIST'], fail);
  if (env.APP_ENV !== 'development') {
    for (const name of ['WHATSAPP_PROVIDER', 'EMAIL_PROVIDER'] as const) {
      if (env[name] !== 'log') continue;
      if (env.APP_ENV === 'production') fail(name, 'log is never for production');
      else if (!env.MESSAGE_ALLOW_LIST)
        fail(name, 'log needs MESSAGE_ALLOW_LIST outside development');
    }
    // Files would travel unencrypted. The deployed scanner is a container bound to the Worker.
    if (env.SCANNER_ADDRESS) fail('SCANNER_ADDRESS', 'an address is for development only');
    return;
  }
  if (!local(new URL(env.SUPABASE_URL).hostname)) {
    fail('SUPABASE_URL', 'development must use a local Supabase');
  }
  if (env.SCANNER_ADDRESS && !local(env.SCANNER_ADDRESS.split(':')[0])) {
    fail('SCANNER_ADDRESS', 'development must use a local scanner');
  }
}

const failWith =
  (ctx: z.core.$RefinementCtx): Fail =>
  (path, message) =>
    ctx.addIssue({ code: 'custom', path: [path], message });

const apiSchema = z
  .object({
    ...shared,
    PUBLIC_BASE_URL: z.url().transform((u) => new URL(u).origin),
    STAFF_BASE_URL: z.url().transform((u) => new URL(u).origin),
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    OTP_HMAC_KEY: secret,
    OTP_HMAC_KEY_ID: z.string().min(1),
    /**
     * The R2 portals. Off unless switched on, so that shipping the code does not launch them:
     * the specification does not allow that before R1 runs live (C-49).
     */
    PORTALS: z.enum(['on', 'off']).default('off'),
    /** Turnstile on the public forms (T-09, T-11). Both or neither; needed outside development. */
    TURNSTILE_SITE_KEY: z.string().min(1).optional(),
    TURNSTILE_SECRET: z.string().min(1).optional(),
    /** Signs what Meta sends us. */
    META_APP_SECRET: z.string().min(1).optional(),
    /** Our own word, typed into Meta's settings page, that proves the address is ours. */
    META_VERIFY_TOKEN: z.string().min(16).optional(),
    RESEND_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
  })
  .superRefine((env, ctx) => {
    const fail = failWith(ctx);
    checkShared(env, fail);
    if (env.APP_ENV !== 'development' || env.TURNSTILE_SITE_KEY || env.TURNSTILE_SECRET) {
      for (const name of ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET'] as const)
        if (!env[name]) fail(name, 'the public forms need the Turnstile keys');
    }
    if (env.WHATSAPP_PROVIDER === 'meta')
      requireAll(env, ['META_APP_SECRET', 'META_VERIFY_TOKEN'], fail);
    if (env.EMAIL_PROVIDER === 'resend') requireAll(env, ['RESEND_WEBHOOK_SECRET'], fail);
    if (env.PUBLIC_BASE_URL === env.STAFF_BASE_URL) {
      fail('STAFF_BASE_URL', 'staff and public sites must not share a hostname (ADR-014)');
    }
  });
const workerSchema = sharedSchema.superRefine((env, ctx) => checkShared(env, failWith(ctx)));

export type Env = z.infer<typeof apiSchema>;
export type WorkerEnv = z.infer<typeof workerSchema>;

function read<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  // Names and reasons only. Values may be secrets.
  const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid configuration. ${problems.join('; ')}`);
}

export const readEnv = (raw: unknown): Env => read(apiSchema, raw);
/** The background worker gets no login key and no public address. */
export const readWorkerEnv = (raw: unknown): WorkerEnv => read(workerSchema, raw);
