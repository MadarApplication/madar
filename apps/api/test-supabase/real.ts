import { execFileSync } from 'node:child_process';
import type { CreateProperty, referenceResponse } from '@madar/contracts';
import type { z } from 'zod';
import { totp } from '@madar/database/testing';
import type { OutgoingMessage } from '@madar/messaging';
import { createApp } from '../src/app';
import { readEnv } from '../src/env';
import { clamdScanner } from '../src/gateways/clamd';
import { whatsappWebhooks } from '@madar/messaging';
import { supabaseAuth, supabaseDatabase, supabaseFiles } from '../src/gateways/supabase';
import { createLogger } from '../src/lib/logger';
import { Browser, codeIn, testEnv } from '../test/support';
import { tcp } from '../test/tcp';

/** Our API on a real Supabase and a real ClamAV. Only the message providers are imitated. */
export const env = readEnv({
  ...testEnv,
  PORTALS: 'on',
  SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
});
export const META_SECRET = 'test-app-secret';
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
  // Meta is imitated: the signature is checked as the real one is.
  webhooks: { meta: whatsappWebhooks({ appSecret: META_SECRET, phoneNumberId: '777' }) },
  files,
  scanner,
  humanCheck: null,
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

/** Runs as the database owner. */
export const sql = (text: string) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_madar', 'psql', '-qU', 'postgres'], {
    input: `\\set ON_ERROR_STOP on\n${text}`,
  });

export const addStaffMember = (phone: string, role: string) =>
  sql(`
    with c as (insert into app.contacts (phone_e164, name) values ('${phone}', 'DEMO') returning id),
      a as (insert into app.accounts (contact_id, kind) select id, 'staff' from c returning id),
      s as (insert into app.staff (account_id) select id from a returning id)
    insert into app.staff_roles (staff_id, role) select id, '${role}' from s;`);

/** A complete draft: everything the reviews need except its papers. */
export async function addProperty(b: Browser, key: string = crypto.randomUUID()) {
  const { areas } = (await b.call<z.infer<typeof referenceResponse>>('GET', '/reference')).data;
  const property: CreateProperty = {
    type: 'warehouse',
    areaId: areas.find((a) => a.code === '10th-of-ramadan')!.id,
    name: 'DEMO Warehouse',
    landM2: 500.5,
    specs: { fire_system: true },
    address: 'DEMO address',
    plot: 'قطعة ٩٩',
    ownerName: 'DEMO Owner',
    ownerPhone: '01100000001',
    ownerInformed: true,
    represented: false,
    location: { lat: 30.3, lng: 31.7 },
    source: 'sales',
    measures: { areaM2: 400, heightM: 8.5, powerKva: 200, loadingDoors: 2, frontageM: null },
    offers: [{ operation: 'rent', price: '9500000' }],
  };
  const added = await b.call<{ id: string }>('POST', '/properties', property, {
    'idempotency-key': key,
  });
  if (added.status !== 200) throw new Error(`No property: ${added.code}\n${logs.join('\n')}`);
  return added;
}
