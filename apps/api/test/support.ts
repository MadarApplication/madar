import type { ErrorCode } from '@madar/contracts';
import { TestDatabase } from '@madar/database/testing';
import type { MessageChannel, OutgoingMessage } from '@madar/messaging';
import { createApp } from '../src/app';
import { readEnv } from '../src/env';
import type { AuthService, Database, Session } from '../src/gateways/ports';
import { createLogger } from '../src/lib/logger';

export const PUBLIC = 'http://localhost:4300';
export const STAFF = 'http://staff.localhost:4300';
export const GOOD_TOTP = '246810';

export const testEnv = {
  APP_ENV: 'development',
  PUBLIC_BASE_URL: PUBLIC,
  STAFF_BASE_URL: STAFF,
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-test',
  SUPABASE_SECRET_KEY: 'secret-test',
  OTP_HMAC_KEY: 'test-key-that-is-long-enough-to-pass-validation',
  OTP_HMAC_KEY_ID: 'test',
  SMS_PROVIDER: 'log',
  SMS_PART_COST_PIASTRES: '30',
};

type Claims = { sub: string; aal: 'aal1' | 'aal2'; exp: number };
const encode = (value: object) => btoa(JSON.stringify(value));
export const token = (claims: Partial<Claims> & { sub: string }) =>
  `h.${encode({ aal: 'aal1', exp: Date.now() / 1000 + 3600, ...claims })}.s`;
const claimsOf = (t: string) => JSON.parse(atob(t.split('.')[1]!)) as Claims;

/** The real SQL functions, called with the same roles and claims as the Data API uses. */
function realDatabase(db: TestDatabase): Database {
  const call = async <T>(
    caller: Parameters<TestDatabase['as']>[0],
    fn: string,
    args: object = {},
  ) => {
    const names = Object.keys(args);
    const values = Object.values(args).map((v: unknown) =>
      v !== null && typeof v === 'object' ? JSON.stringify(v) : v,
    );
    const list = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
    return (await db.as<{ r: T }>(caller, `select api.${fn}(${list}) as r`, values))[0]!.r;
  };
  return {
    asService: (fn, args) => call({ role: 'service_role' }, fn, args),
    asVisitor: (fn, args) => call({ role: 'anon' }, fn, args),
    asUser: (accessToken, fn, args) => {
      const { sub, aal } = claimsOf(accessToken);
      return call({ role: 'authenticated', sub, aal }, fn, args);
    },
    readPublic: (view, columns) => db.as({ role: 'anon' }, `select ${columns} from api.${view}`),
  };
}

/** Stands in for Supabase Auth, the only outside service. */
export class FakeAuth implements AuthService {
  readonly users = new Map<string, string>();
  readonly factors = new Map<string, { id: string; verified: boolean }[]>();
  readonly signedOut: string[] = [];
  /** Makes the login service fail when a login is removed. */
  removalWorks = true;
  private readonly refreshTokens = new Map<string, Claims>();

  private issue(sub: string, aal: Claims['aal']): Session {
    const refreshToken = crypto.randomUUID();
    this.refreshTokens.set(refreshToken, { sub, aal, exp: 0 });
    return { accessToken: token({ sub, aal }), refreshToken };
  }
  async openSession(loginKey: string) {
    const authUserId = this.users.get(loginKey) ?? crypto.randomUUID();
    this.users.set(loginKey, authUserId);
    return { ...this.issue(authUserId, 'aal1'), authUserId };
  }
  async refresh(refreshToken: string) {
    const claims = this.refreshTokens.get(refreshToken);
    this.refreshTokens.delete(refreshToken);
    return claims ? this.issue(claims.sub, claims.aal) : null;
  }
  async signOut(accessToken: string) {
    this.signedOut.push(accessToken);
  }
  async removeLogin(authUserId: string) {
    if (!this.removalWorks) throw new Error('login service down');
    this.factors.delete(authUserId);
    for (const [key, id] of this.users) if (id === authUserId) this.users.delete(key);
    for (const [t, claims] of this.refreshTokens)
      if (claims.sub === authUserId) this.refreshTokens.delete(t);
  }
  async listTotpFactors(accessToken: string) {
    return this.factors.get(claimsOf(accessToken).sub) ?? [];
  }
  async enrolTotp(session: Session) {
    const factor = { id: crypto.randomUUID(), verified: false };
    const { sub } = claimsOf(session.accessToken);
    this.factors.set(sub, [...(this.factors.get(sub) ?? []), factor]);
    return {
      factorId: factor.id,
      secret: 'DEMOSECRET',
      uri: 'otpauth://totp/Madar',
      qrCode: 'data:image/svg+xml,<svg/>',
    };
  }
  async verifyTotp(session: Session, factorId: string, code: string) {
    const { sub } = claimsOf(session.accessToken);
    const factor = this.factors.get(sub)?.find((f) => f.id === factorId);
    if (!factor || code !== GOOD_TOTP) return null;
    factor.verified = true;
    return this.issue(sub, 'aal2');
  }
}

export class TestApi {
  readonly sent: OutgoingMessage[] = [];
  readonly logs: string[] = [];
  smsWorks = true;
  private background: Promise<unknown>[] = [];

  private constructor(
    readonly db: TestDatabase,
    readonly auth: FakeAuth,
  ) {}

  static async create() {
    const api = new TestApi(await TestDatabase.create(), new FakeAuth());
    return api;
  }

  private readonly sms: MessageChannel = {
    id: 'sms',
    send: async (message) => {
      if (!this.smsWorks) throw new Error(`provider down for ${message.to}`);
      this.sent.push(message);
      return { status: 'accepted', providerId: 'x' };
    },
  };

  readonly app = createApp({
    env: readEnv(testEnv),
    log: createLogger((_level, line) => this.logs.push(line)),
    sms: this.sms,
    database: () => realDatabase(this.db),
    auth: () => this.auth,
  });

  browser(origin: string, ip = crypto.randomUUID()) {
    return new Browser(this, origin, ip);
  }

  async fetch(request: Request) {
    const response = await this.app.fetch(
      request,
      {},
      {
        waitUntil: (work: Promise<unknown>) => void this.background.push(work),
        passThroughOnException: () => {},
        props: {},
      },
    );
    await Promise.all(this.background.splice(0));
    return response;
  }

  lastCode(phone: string) {
    const message = this.sent.findLast((m) => m.to === phone);
    return /\d{6}/.exec(message?.body ?? '')?.[0];
  }
}

export interface Reply<T = Record<string, unknown>> {
  status: number;
  data: T;
  code: ErrorCode | undefined;
  error: { message: string; fields?: Record<string, string>; requestId: string } | undefined;
  cookies: string[];
}

/** Keeps cookies like a real browser would for one site. */
export class Browser {
  readonly jar = new Map<string, string>();
  constructor(
    private readonly api: Pick<TestApi, 'fetch'>,
    private readonly origin: string,
    private readonly ip: string,
  ) {}

  async call<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply<T>> {
    const response = await this.api.fetch(
      new Request(`${this.origin}/api/v1${path}`, {
        method,
        headers: {
          origin: this.origin,
          'x-madar-client': 'web',
          'cf-connecting-ip': this.ip,
          cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '),
          ...(body !== undefined && { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }),
    );
    const cookies = response.headers.getSetCookie();
    for (const cookie of cookies) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
      if (/max-age=0/i.test(cookie)) this.jar.delete(name!);
      else this.jar.set(name!, value!);
    }
    const json = await response.json<{ data: T; error?: Reply['error'] & { code: ErrorCode } }>();
    return {
      status: response.status,
      data: json.data,
      code: json.error?.code,
      error: json.error,
      cookies,
    };
  }

  /** Requests a code and enters it. */
  async login(
    api: Pick<TestApi, 'lastCode'>,
    phone: string,
    purpose: string,
    privacyVersionId?: string,
  ) {
    const sent = await this.call<{ challengeId: string }>('POST', '/otp/send', {
      purpose,
      phone,
      privacyVersionId,
    });
    return this.call<{ next: string }>('POST', '/otp/verify', {
      purpose,
      phone,
      challengeId: sent.data.challengeId,
      code: api.lastCode(phone),
    });
  }
}
