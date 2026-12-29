import { totp } from '@madar/database/testing';
import type { OutgoingMessage } from '@madar/messaging';
import { createApp } from '../src/app';
import { readEnv } from '../src/env';
import { clamdScanner } from '../src/gateways/clamd';
import { supabaseAuth, supabaseDatabase, supabaseFiles } from '../src/gateways/supabase';
import { createLogger } from '../src/lib/logger';
import { Browser, codeIn, testEnv } from '../test/support';
import { tcp } from '../test/tcp';

/** Our API on a real Supabase and a real ClamAV. Only the message providers are imitated. */
export const env = readEnv({
  ...testEnv,
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
});
export const sent: OutgoingMessage[] = [];
export const logs: string[] = [];
export const files = supabaseFiles(env);
/** The age of the signatures depends on the day the tests run, so it is not judged here. */
export const scanner = clamdScanner(() => tcp(3310), { maxSignatureAgeDays: 365 });
const send = (message: OutgoingMessage) => {
  sent.push(message);
  return Promise.resolve({ status: 'accepted' as const, providerId: message.id });
};
const app = createApp({
  env,
  log: createLogger((_level, line) => logs.push(line)),
  channels: { whatsapp: { id: 'whatsapp', send }, email: { id: 'email', send } },
  webhooks: {},
  files,
  scanner,
  database: ({ requestId }) => supabaseDatabase(env, requestId),
  auth: ({ clientIp }) => supabaseAuth(env, clientIp),
});
export const api = {
  async fetch(request: Request) {
    const work: Promise<unknown>[] = [];
    const response = await app.fetch(
      request,
      {},
      {
        waitUntil: (w: Promise<unknown>) => void work.push(w),
        passThroughOnException() {},
        props: {},
      },
    );
    await Promise.all(work);
    return response;
  },
  lastCode: (phone: string) => codeIn(sent.findLast((m) => m.to === phone)),
};
export const browser = (origin: string) => new Browser(api, origin, '203.0.113.7');
export const db = supabaseDatabase(env, 'real-test');
export const auth = supabaseAuth(env, '203.0.113.7');
export const newPhone = () => `+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

export const direct = (path: string, key: string, init: RequestInit = {}) =>
  fetch(`${env.SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: key, 'content-type': 'application/json', ...(init.headers as object) },
  });

/** Sets up an authenticator and passes the second step with it. */
export async function addAuthenticator(b: Browser) {
  const setup = await b.call<{ factorId: string; secret: string }>(
    'POST',
    '/staff/session/totp/setup',
  );
  const { factorId, secret } = setup.data;
  const raised = await b.call('POST', '/staff/session/totp', { code: totp(secret), factorId });
  if (raised.status !== 200) throw new Error(`The second step failed\n${logs.join('\n')}`);
}
