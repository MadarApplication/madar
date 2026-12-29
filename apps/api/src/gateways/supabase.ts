import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Env, WorkerEnv } from '../env';
import type { Bytes } from '../lib/file-check';
import type { AuthService, Database, FileStore, Session } from './ports';

const STATELESS = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

function client(env: WorkerEnv, key: string, headers: Record<string, string>) {
  return createClient(env.SUPABASE_URL, key, {
    auth: STATELESS,
    db: { schema: 'api' },
    global: { headers },
  });
}

type Api = SupabaseClient<never, 'api'>;

async function call<T>(db: Api, fn: string, args: object = {}) {
  const { data, error } = await db.rpc(fn as never, args as never);
  if (error) throw new Error(`Database function ${fn} failed (${error.code})`, { cause: error });
  return data as T;
}

/** For the background worker, which acts for nobody and holds no other key. */
export function serviceDatabase(env: WorkerEnv, requestId: string): Pick<Database, 'asService'> {
  const db = client(env, env.SUPABASE_SECRET_KEY, { 'x-request-id': requestId }) as unknown as Api;
  return { asService: (fn, args) => call(db, fn, args) };
}

export function supabaseDatabase(env: Env, requestId: string): Database {
  const open = (key: string, token?: string) =>
    client(env, key, {
      'x-request-id': requestId,
      ...(token && { Authorization: `Bearer ${token}` }),
    }) as unknown as Api;

  return {
    asService: (fn, args) => call(open(env.SUPABASE_SECRET_KEY), fn, args),
    asUser: (token, fn, args) => call(open(env.SUPABASE_PUBLISHABLE_KEY, token), fn, args),
    asVisitor: (fn, args) => call(open(env.SUPABASE_PUBLISHABLE_KEY), fn, args),
    async readPublic<T>(view: string, columns: string) {
      const { data, error } = await open(env.SUPABASE_PUBLISHABLE_KEY)
        .from(view as never)
        .select(columns);
      if (error) throw new Error(`Reading ${view} failed (${error.code})`, { cause: error });
      const rows: unknown = data;
      return rows as T[];
    },
  };
}

/** Private buckets without any policy: only the secret key opens them (ADR-011). */
export function supabaseFiles(env: WorkerEnv): FileStore {
  const storage = client(env, env.SUPABASE_SECRET_KEY, {}).storage;
  const quarantine = storage.from('quarantine');
  const failed = (what: string, cause: Error) => new Error(`${what} failed`, { cause });
  const status = (error: Error) => Number((error as { statusCode?: string }).statusCode);
  return {
    async quarantine(id, file, type) {
      // The library would otherwise allow an hour in any cache. A signed link ignores this and sends
      // its own end instead, but every other way to the file obeys it. The copy inherits it.
      const options = { contentType: type, cacheControl: '0', upsert: false };
      const { error } = await quarantine.upload(id, file, options);
      if (error) throw failed('Storing the file', error);
    },
    async readQuarantined(id) {
      const { data, error } = await quarantine.download(id).asStream();
      if (error && status(error) === 404) return null;
      if (error) throw failed('Reading the file', error);
      return data as Bytes;
    },
    async discardQuarantined(id) {
      const { error } = await quarantine.remove([id]);
      if (error) throw failed('Removing the file from quarantine', error);
    },
    async keep(id) {
      const { error } = await quarantine.copy(id, id, { destinationBucket: 'documents' });
      if (error && status(error) !== 409) throw failed('Keeping the file', error);
    },
    async read(id) {
      const { data, error } = await storage.from('documents').download(id).asStream();
      if (error && status(error) === 404) return null;
      if (error) throw failed('Reading the file', error);
      return data as Bytes;
    },
    async link(id, fileName, seconds) {
      const { data, error } = await storage
        .from('documents')
        .createSignedUrl(id, seconds, { download: fileName });
      if (error) throw failed('Making the link', error);
      return data.signedUrl;
    },
  };
}

/**
 * ADR-004 option A. Supabase needs an email to issue a session without its own phone codes, so
 * each account gets an internal address from its login key under `.invalid`, a domain that can never receive mail.
 * Proven against a real Supabase by test-supabase/login.test.ts. Run that again after every update of
 * supabase-js or of the Supabase images.
 */
export function supabaseAuth(env: Env, clientIp: string | null): AuthService {
  // Supabase limits login attempts per IP address. All our calls leave from the server, so without
  // this header every customer would share one limit. It works only with the secret key, and only
  // when "IP address forwarding" is switched on in the project.
  const headers: Record<string, string> = clientIp ? { 'sb-forwarded-for': clientIp } : {};
  // A new client per call, because each one remembers the session it last used.
  const auth = () => client(env, env.SUPABASE_SECRET_KEY, headers).auth;
  const asPerson = async (session: Session) => {
    const person = auth();
    const { error } = await person.setSession({
      access_token: session.accessToken,
      refresh_token: session.refreshToken,
    });
    if (error) throw new Error('Session was rejected', { cause: error });
    return person;
  };
  const toSession = (s: { access_token: string; refresh_token: string }): Session => ({
    accessToken: s.access_token,
    refreshToken: s.refresh_token,
  });

  return {
    async openSession(loginKey) {
      const email = `${loginKey}@login.madar.invalid`;
      const created = await auth().admin.createUser({ email, email_confirm: true });
      if (created.error && created.error.code !== 'email_exists') {
        throw new Error('Creating the auth user failed', { cause: created.error });
      }
      const link = await auth().admin.generateLink({ type: 'magiclink', email });
      if (link.error) throw new Error('Creating the login token failed', { cause: link.error });
      const { data, error } = await auth().verifyOtp({
        type: 'email',
        token_hash: link.data.properties.hashed_token,
      });
      if (error || !data.session) throw new Error('Opening the session failed', { cause: error });
      return { ...toSession(data.session), authUserId: link.data.user.id };
    },
    async refresh(refreshToken) {
      const { data, error } = await auth().refreshSession({ refresh_token: refreshToken });
      if (error && error.status !== undefined && error.status >= 500) {
        throw new Error('Refreshing the session failed', { cause: error });
      }
      return data.session ? toSession(data.session) : null;
    },
    async signOut(accessToken) {
      const { error } = await auth().admin.signOut(accessToken, 'local');
      // An expired or unknown token is already signed out.
      if (error && (error.status === undefined || error.status >= 500)) {
        throw new Error('Signing out failed', { cause: error });
      }
    },
    async removeLogin(authUserId) {
      const { error } = await auth().admin.deleteUser(authUserId);
      if (error && error.code !== 'user_not_found') {
        throw new Error('Removing the login failed', { cause: error });
      }
    },
    async listTotpFactors(accessToken) {
      const { data, error } = await auth().getUser(accessToken);
      if (error) throw new Error('Reading login factors failed', { cause: error });
      return (data.user.factors ?? [])
        .filter((f) => f.factor_type === 'totp')
        .map((f) => ({ id: f.id, verified: f.status === 'verified' }));
    },
    async enrolTotp(session) {
      const person = await asPerson(session);
      // Supabase counts unfinished setups too. Without this, reloading the page a few times would
      // use up the allowance and lock the person out.
      const factors = await person.mfa.listFactors();
      for (const factor of factors.data?.all ?? []) {
        if (factor.status === 'unverified') await person.mfa.unenroll({ factorId: factor.id });
      }
      const { data, error } = await person.mfa.enroll({
        factorType: 'totp',
        issuer: 'Madar',
        friendlyName: `Madar ${new Date().toISOString()}`,
      });
      if (error) throw new Error('Starting the authenticator setup failed', { cause: error });
      const { secret, uri, qr_code: qrCode } = data.totp;
      return { factorId: data.id, secret, uri, qrCode };
    },
    async verifyTotp(session, factorId, code) {
      const person = await asPerson(session);
      const { data, error } = await person.mfa.challengeAndVerify({ factorId, code });
      if (error && (error.status === undefined || error.status >= 500)) {
        throw new Error('Checking the authenticator code failed', { cause: error });
      }
      return error ? null : toSession(data);
    },
  };
}
