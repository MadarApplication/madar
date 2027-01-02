import { createHmac } from 'node:crypto';
import { resendWebhooks, whatsappWebhooks } from '@madar/messaging';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readWorkerEnv } from '../src/env';
import { consume, everyMinute, FAILED_QUEUE, type JobTools } from '../src/jobs';
import type { Bytes } from '../src/lib/file-check';
import type { QueuedMessage } from '../src/modules/messages/service';
import { pdf } from './files';
import { PUBLIC, realDatabase, TestApi, testEnv } from './support';

const APP_SECRET = 'meta-app-secret';
const VERIFY = 'our-own-verify-token';
const SVIX = `whsec_${btoa('resend-signing-secret')}`;
const PHONE = '+201000000000';

let api: TestApi;
let tools: JobTools;
beforeAll(async () => {
  api = await TestApi.create({
    ...testEnv,
    WHATSAPP_PROVIDER: 'meta',
    META_PHONE_NUMBER_ID: '777',
    META_ACCESS_TOKEN: 'x',
    META_APP_SECRET: APP_SECRET,
    META_VERIFY_TOKEN: VERIFY,
    MESSAGE_ALLOW_LIST: PHONE,
  });
  api.webhooks.meta = whatsappWebhooks({ appSecret: APP_SECRET, phoneNumberId: '777' });
  api.webhooks.resend = resendWebhooks({ secret: SVIX });
  await api.db.admin(`insert into app.message_types (code, audience, channels, valid_for, requested)
    values ('test', 'seeker', '{whatsapp,email}', '1 hour', true)`);
  tools = {
    env: readWorkerEnv(testEnv),
    log: (_level, event) => void api.logs.push(event),
    channels: api.channels,
    db: realDatabase(api.db),
    files: api.files,
    scanner: { scan: (file) => api.scanner.scan(file) },
    seals: null,
    texts: {
      test: { whatsapp: () => ({ kind: 'template', name: 't', language: 'ar', components: [] }) },
    },
  };
});
const works = ({ id }: { id: string }) => ({
  status: 'accepted' as const,
  providerId: `p-${id}`,
});
beforeEach(() => {
  api.sent.length = 0;
  api.logs.length = 0;
  api.answer = works;
});
afterEach(() => api.db.admin(`update app.outbox set sent_at = now()`));

/** The queue of Cloudflare, as far as we use it. */
class FakeQueue {
  waiting: string[] = [];
  readonly delays: number[] = [];
  works = true;
  async sendBatch(messages: Iterable<{ body: QueuedMessage }>) {
    if (!this.works) throw new Error('queue down');
    for (const { body } of messages) this.waiting.push(body.messageId);
  }
  async run(name = 'madar-messages') {
    const messages = this.waiting.splice(0).map((messageId) => ({
      body: { messageId },
      ack: () => undefined,
      retry: ({ delaySeconds }: { delaySeconds: number }) => {
        this.waiting.push(messageId);
        this.delays.push(delaySeconds);
      },
    }));
    await consume(tools, {
      queue: name,
      messages: messages as unknown as Message<QueuedMessage>[],
    });
  }
  get binding() {
    return this as unknown as Queue<QueuedMessage>;
  }
}
const add = async () =>
  (
    await api.db.admin<{ id: string }>(
      `select app.queue_message('test', 'whatsapp', $1, 'operations') as id`,
      [PHONE],
    )
  )[0]!.id;
const state = async (id: string) =>
  (await api.db.admin<{ state: string }>(`select state from app.messages where id = $1`, [id]))[0]!
    .state;

const post = (path: string, body: string, headers: Record<string, string>) =>
  api.fetch(new Request(`${PUBLIC}/api/v1/webhooks/${path}`, { method: 'POST', body, headers }));
const fromMeta = (value: object, secret = APP_SECRET) => {
  const body = JSON.stringify({
    entry: [
      {
        changes: [{ field: 'messages', value: { metadata: { phone_number_id: '777' }, ...value } }],
      },
    ],
  });
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  return post('whatsapp', body, { 'x-hub-signature-256': `sha256=${signature}` });
};
const report = (id: string, status: string) => ({
  statuses: [{ id: `p-${id}`, status, timestamp: '1750030073', biz_opaque_callback_data: id }],
});

describe('from a command to delivery', () => {
  it('goes through the queue once, and Meta reports what became of it', async () => {
    const id = await add();
    const queue = new FakeQueue();
    await everyMinute(tools, queue.binding);
    expect(queue.waiting).toEqual([id]);
    await everyMinute(tools, queue.binding);
    queue.waiting.push(id);
    await queue.run();
    expect(api.sent).toMatchObject([{ id, to: PHONE }]);
    expect([await state(id), queue.waiting]).toEqual(['accepted', []]);

    expect((await fromMeta(report(id, 'delivered'))).status).toBe(200);
    expect(await state(id)).toBe('delivered');
    expect((await fromMeta(report(id, 'sent'))).status).toBe(200);
    expect(await state(id)).toBe('delivered');
  });

  it('waits longer after each refusal that will pass, then succeeds', async () => {
    const queue = new FakeQueue();
    const id = await add();
    queue.waiting.push(id);
    api.answer = () => ({ status: 'failed', retryable: true, reason: 'meta_130429' });
    await queue.run();
    await queue.run();
    expect(queue.delays).toEqual([30, 120]);
    api.answer = works;
    await queue.run();
    expect([await state(id), queue.waiting]).toEqual(['accepted', []]);
  });

  it.each([
    ['failed', { status: 'failed', retryable: false, reason: 'meta_131026' }],
    ['unknown', { status: 'unknown', reason: 'no_answer' }],
  ] as const)('does not try again when the answer is %s', async (expected, answer) => {
    const queue = new FakeQueue();
    const id = await add();
    queue.waiting.push(id);
    api.answer = () => answer;
    await queue.run();
    expect([await state(id), queue.waiting]).toEqual([expected, []]);
  });

  it('keeps the message while the queue or the database is down', async () => {
    const queue = new FakeQueue();
    queue.works = false;
    const id = await add();
    await everyMinute(tools, queue.binding);
    expect(api.logs).toContain('job.failed');
    await api.db.admin(`update app.outbox set claimed_at = now() - interval '3 minutes'`);
    queue.works = true;
    await everyMinute(tools, queue.binding);
    expect(queue.waiting).toEqual([id]);

    const { db } = tools;
    tools.db = { asService: () => Promise.reject(new Error('down')) };
    await queue.run();
    tools.db = db;
    expect([await state(id), queue.waiting]).toEqual(['queued', [id]]);
    // Too often: it ends in the queue for failed messages, and a person hears of it.
    await queue.run(FAILED_QUEUE);
    expect([await state(id), api.sent]).toEqual(['failed', []]);
  });
});

describe('POST /webhooks', () => {
  it('stores nothing without the right signature', async () => {
    const id = await add();
    const count = () => api.db.admin(`select count(*)::int as n from app.webhook_events`);
    const before = await count();
    expect((await fromMeta(report(id, 'delivered'), 'guess')).status).toBe(403);
    expect((await post('whatsapp', '{}', {})).status).toBe(403);
    expect((await post('resend', '{}', {})).status).toBe(403);
    expect(await count()).toEqual(before);
    expect(api.logs.join()).toContain('webhook.bad_signature');
  });

  it('reads the reports of Resend', async () => {
    const [row] = await api.db.admin<{ id: string }>(
      `select app.queue_message('test', 'email', 'demo@example.com', 'operations') as id`,
    );
    const id = row!.id;
    const body = JSON.stringify({
      type: 'email.bounced',
      created_at: '2026-02-22T23:41:12.126Z',
      data: { email_id: 'e1', tags: { message_id: id } },
    });
    const at = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', 'resend-signing-secret')
      .update(`msg_1.${at}.${body}`)
      .digest('base64');
    const headers = {
      'svix-id': 'msg_1',
      'svix-timestamp': at,
      'svix-signature': `v1,${signature}`,
    };
    expect((await post('resend', body, headers)).status).toBe(200);
    expect(await state(id)).toBe('failed');
  });

  it('refuses a request that is too large before reading it', async () => {
    const reply = await post('whatsapp', 'x'.repeat(3 * 1024 * 1024 + 1), {});
    expect(reply.status).toBe(400);
  });

  it('does not exist for a provider that is not in use', async () => {
    const plain = await TestApi.create();
    for (const path of ['whatsapp', 'resend']) {
      const request = new Request(`${PUBLIC}/api/v1/webhooks/${path}`, { method: 'POST' });
      expect((await plain.fetch(request)).status).toBe(404);
    }
    const get = new Request(`${PUBLIC}/api/v1/webhooks/whatsapp`);
    expect((await plain.fetch(get)).status).toBe(404);
  });

  it('answers the check of Meta only with our own word', async () => {
    const check = async (token: string, challenge = '1158201444') => {
      const query = new URLSearchParams({
        'hub.mode': 'subscribe',
        'hub.verify_token': token,
        'hub.challenge': challenge,
      });
      const reply = await api.fetch(
        new Request(`${PUBLIC}/api/v1/webhooks/whatsapp?${query.toString()}`),
      );
      return [reply.status, await reply.text()];
    };
    expect(await check(VERIFY)).toEqual([200, '1158201444']);
    expect((await check('guess'))[0]).toBe(403);
    expect((await check(VERIFY, '<script>'))[0]).toBe(403);
  });
});

describe('login codes', () => {
  it('are recorded with their delivery, and the code itself is nowhere', async () => {
    const privacy = await api.db.privacyText();
    const sent = await api.browser(PUBLIC).call<{ challengeId: string }>('POST', '/otp/send', {
      purpose: 'customer_login',
      phone: '+201099999999',
      privacyVersionId: privacy,
    });
    const id = sent.data.challengeId;
    expect(await state(id)).toBe('accepted');
    await fromMeta(report(id, 'delivered'));
    expect(await state(id)).toBe('delivered');

    const code = api.lastCode('+201099999999')!;
    expect(code).toMatch(/^\d{6}$/);
    const tables = await api.db.admin<{ name: string }>(
      `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'app' and c.relkind = 'r'`,
    );
    expect(tables.length).toBeGreaterThan(20);
    for (const { name } of tables) {
      // Six digits also appear inside ids and times, so only a value of its own counts.
      const rows = await api.db.admin(
        `select 1 from app.${name} t, lateral jsonb_each_text(to_jsonb(t)) v
         where v.value ~ ('(^|[^0-9a-f.])' || $1 || '($|[^0-9a-f])')`,
        [code],
      );
      expect(rows, name).toEqual([]);
    }
    expect(api.logs.join('\n')).not.toContain(code);
  });
});

it('finishes a scan that was interrupted (promised in 2.2)', async () => {
  const id = crypto.randomUUID();
  const file = pdf();
  const sha256 = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(file))),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
  const property = await api.db.property(await api.db.staff('+201088888888', 'sales_manager'));
  await api.db.admin(
    `insert into app.documents (id, property_id, kind, media_type, size_bytes, sha256, uploaded_by, uploaded_at)
     select $1, $4, 'licence', 'application/pdf', $2, $3, id, now() - interval '2 minutes'
     from app.staff limit 1`,
    [id, file.length, sha256, property],
  );
  await api.files.quarantine(id, new Response(new Uint8Array(file)).body as Bytes);
  const scan = async () => {
    await everyMinute(tools, new FakeQueue().binding);
    return (await api.db.admin<{ s: string }>(`select app.document_state($1) as s`, [id]))[0]!.s;
  };
  expect(await scan()).toBe('scanning');
  api.scanner = {
    scan: async (body) => {
      await new Response(body).arrayBuffer();
      const signaturesAt = new Date().toISOString();
      return { verdict: 'clean', finding: null, engine: 'test', signaturesAt };
    },
  };
  expect(await scan()).toBe('available');
  expect([api.files.waiting.has(id), api.files.kept.has(id)]).toEqual([false, true]);
});
