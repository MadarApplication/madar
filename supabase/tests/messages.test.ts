import { randomUUID } from 'node:crypto';
import { catalogue } from '@madar/messaging';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestDatabase } from './harness';

const PHONE = '+201111111111';
let db: TestDatabase;
let contact: string;
let privacy: string;

beforeEach(async () => {
  db = await TestDatabase.create();
  // No module has its own messages yet, so the tests add two types.
  await db.admin(`insert into app.message_types (code, audience, channels, valid_for, requested, params)
    values ('test_news', 'seeker', '{whatsapp,email}', '1 hour', false, '{title}'),
           ('test_asked', 'seeker', '{whatsapp}', '1 hour', true, '{}')`);
  privacy = await db.privacyText();
  const [row] = await db.admin<{ id: string }>(
    `insert into app.contacts (phone_e164) values ($1) returning id`,
    [PHONE],
  );
  contact = row!.id;
  await db.admin(
    `insert into app.privacy_consents (contact_id, content_version_id, purpose, channel)
     values ($1, $2, 'service', 'web')`,
    [contact, privacy],
  );
});

const service = async <T>(sql: string, params: unknown[] = []) =>
  (await db.as<{ r: T }>({ role: 'service_role' }, `select ${sql} as r`, params))[0]!.r;

async function queue(type = 'test_news', over: { reserve?: string; contact?: string | null } = {}) {
  const [row] = await db.admin<{ id: string }>(
    `select app.queue_message($1, 'whatsapp', $2, $3, $4, $5) as id`,
    [
      type,
      PHONE,
      over.reserve ?? 'operations',
      type === 'test_news' ? '{"title":"x"}' : '{}',
      over.contact === undefined ? contact : over.contact,
    ],
  );
  return row!.id;
}
const begin = (id: string, cost = 30) =>
  service<{ send: boolean }>(`api.begin_message_send($1, $2)`, [
    id,
    JSON.stringify({ whatsapp: cost, email: 0 }),
  ]);
const finish = (id: string, result: string, providerId: string | null = null) =>
  service<{ retry: boolean }>(`api.finish_message_send($1, $2, $3, 'why')`, [
    id,
    result,
    providerId,
  ]);
const message = async (id: string) =>
  (
    await db.admin<{ state: string; reason: string | null; cost_piastres: number | null }>(
      `select state, reason, cost_piastres from app.messages where id = $1`,
      [id],
    )
  )[0]!;
const topics = async () =>
  (await db.admin<{ topic: string }>(`select topic from app.outbox order by id`)).map(
    (r) => r.topic,
  );
const receive = async (...events: object[]) => {
  const at = '2026-01-01T00:00:00Z';
  await service(`api.receive_webhook('meta', $1)`, [
    JSON.stringify(events.map((e) => ({ kind: 'status', at, ...e }))),
  ]);
  return service<number>(`api.process_webhook_events()`);
};

describe('message types', () => {
  it('each have a text for each of their channels, and no text is left over', async () => {
    const rows = await db.admin<{ code: string; channels: string[] }>(
      `select code, channels from app.message_types where code not like 'test%' order by code`,
    );
    expect(rows.map((r) => [r.code, r.channels])).toEqual(
      Object.entries(catalogue)
        .map(([code, channels]) => [code, Object.keys(channels ?? {})])
        .sort(),
    );
  });

  it.each([
    ['owner', 'client_name'],
    ['broker', 'client_phone'],
    ['owner', 'client_budget'],
    ['seeker', 'exact_address'],
  ])('can never tell the %s the %s', async (audience, param) => {
    await expect(
      db.admin(
        `insert into app.message_types (code, audience, channels, valid_for, requested, params)
         values ('test_bad', $1, '{whatsapp}', '1 hour', false, array[$2])`,
        [audience, param],
      ),
    ).rejects.toThrow(/no_client|no_address/);
  });

  it('take exactly their declared values, on their declared channels', async () => {
    const attempt = (type: string, channel: string, to: string, params: string) =>
      db.admin(`select app.queue_message($1, $2, $3, 'operations', $4)`, [
        type,
        channel,
        to,
        params,
      ]);
    await expect(attempt('test_news', 'whatsapp', PHONE, '{}')).rejects.toThrow(/exactly/);
    await expect(
      attempt('test_news', 'whatsapp', PHONE, '{"title":"x","client_name":"y"}'),
    ).rejects.toThrow(/exactly/);
    await expect(attempt('test_asked', 'email', 'a@example.com', '{}')).rejects.toThrow(
      /queued on/,
    );
    await expect(attempt('login_code', 'whatsapp', PHONE, '{}')).rejects.toThrow(/queued on/);
    await expect(attempt('test_news', 'email', PHONE, '{"title":"x"}')).rejects.toThrow(/check/);
  });
});

describe('sending', () => {
  it('hands each message to the queue once, by id only, and leaves the alerts alone', async () => {
    const id = await queue();
    await db.admin(`select app.emit('alert.message_cap_near', '{}', 'a')`);
    const taken = await service<{ id: number; messageId: string }[]>(`api.claim_outbox()`);
    expect(taken).toEqual([{ id: expect.any(Number), messageId: id }]);
    expect(await service(`api.claim_outbox()`)).toEqual([]);

    // The worker stopped before it confirmed: the claim opens again.
    await db.admin(`update app.outbox set claimed_at = now() - interval '3 minutes'`);
    expect(await service(`api.claim_outbox()`)).toHaveLength(1);
    await service(`api.mark_outbox_sent($1)`, [JSON.stringify([taken[0]!.id])]);
    await db.admin(`update app.outbox set claimed_at = now() - interval '3 minutes'`);
    expect(await service(`api.claim_outbox()`)).toEqual([]);
    expect(await db.admin(`select topic from app.outbox where sent_at is null`)).toEqual([
      { topic: 'alert.message_cap_near' },
    ]);
  });

  it('is allowed once, however often the queue repeats the id', async () => {
    const id = await queue();
    expect(await begin(id)).toMatchObject({ send: true, to: PHONE, params: { title: 'x' } });
    expect(await begin(id)).toEqual({ send: false });
    await finish(id, 'accepted', 'p1');
    expect(await begin(id)).toEqual({ send: false });
    expect(await message(id)).toMatchObject({ state: 'accepted', cost_piastres: 30 });
  });

  it('tries five times, pays once, then gives up and says so', async () => {
    const id = await queue();
    for (let i = 1; i <= 5; i++) {
      expect((await begin(id)).send).toBe(true);
      expect((await finish(id, 'retry')).retry).toBe(i < 5);
    }
    expect(await message(id)).toMatchObject({ state: 'failed', cost_piastres: 30 });
    expect(await topics()).toEqual(['queue.message', 'alert.message_failed']);
  });

  it('never sends again after a crash in the middle', async () => {
    const id = await queue();
    await begin(id);
    await db.admin(`update app.messages set state_at = now() - interval '11 minutes'`);
    expect(await service(`api.sweep_messages()`)).toMatchObject({ stuck: 1 });
    expect(await message(id)).toMatchObject({ state: 'unknown', reason: 'no_answer' });
    expect(await begin(id)).toEqual({ send: false });
    // Meta can still tell us what became of it.
    await receive({ key: 'k', messageId: id, providerId: 'p', state: 'delivered' });
    expect((await message(id)).state).toBe('delivered');
  });

  it('gives up only on a message that never left', async () => {
    const [waiting, leaving] = [await queue(), await queue()];
    await begin(leaving);
    for (const id of [waiting, leaving]) await service(`api.give_up_message($1)`, [id]);
    expect((await message(waiting)).state).toBe('failed');
    expect((await message(leaving)).state).toBe('sending');
  });

  it.each<[string, string, () => Promise<unknown>]>([
    ['expired', 'too_late', () => db.admin(`update app.messages set expires_at = now()`)],
    ['skipped', 'stopped', () => db.admin(`insert into app.message_stops values ($1)`, [PHONE])],
    ['skipped', 'erased', () => db.admin(`update app.messages set recipient = null`)],
    ['skipped', 'no_consent', () => db.admin(`update app.messages set contact_id = null`)],
  ])('checks at the last moment: %s, %s', async (state, reason, change) => {
    const id = await queue();
    await change();
    expect(await begin(id)).toEqual({ send: false });
    expect(await message(id)).toEqual({ state, reason, cost_piastres: null });
  });

  it('still sends what the person asked for a moment ago', async () => {
    const id = await queue('test_asked');
    await db.admin(`insert into app.message_stops values ($1)`, [PHONE]);
    expect((await begin(id)).send).toBe(true);
  });
});

describe('budget (BR-66, AT-66)', () => {
  const issue = (purpose: string, phone: string, cost: number) =>
    service<{ ok: boolean; code?: string }>(
      `api.issue_otp($1, $2, $3, repeat('a', 64), 'k', $4, $5, 'whatsapp', $6, $7)`,
      [randomUUID(), purpose, phone, randomUUID(), randomUUID(), cost, privacy],
    );

  it('is one count for login codes and other messages', async () => {
    // Neither amount fills the 500 EGP alone.
    expect(await issue('customer_login', '+201555555554', 25_000)).toMatchObject({ ok: true });
    expect((await begin(await queue('test_news', { reserve: 'public' }), 25_001)).send).toBe(false);
    expect((await begin(await queue('test_news', { reserve: 'public' }), 24_980)).send).toBe(true);
    expect(await issue('customer_login', '+201555555555', 30)).toMatchObject({
      code: 'MESSAGE_CAP_REACHED',
    });
    const late = await queue('test_news', { reserve: 'public' });
    expect(await begin(late, 30)).toEqual({ send: false });
    expect(await message(late)).toMatchObject({ state: 'skipped', reason: 'budget' });
    // The other reserves are untouched.
    expect((await begin(await queue(), 30)).send).toBe(true);
  });

  it('records a login code as a message, without the code', async () => {
    await issue('customer_login', '+201555555555', 30);
    expect(
      await db.admin(`select type, channel, recipient, params, state, reserve from app.messages`),
    ).toEqual([
      {
        type: 'login_code',
        channel: 'whatsapp',
        recipient: '+201555555555',
        params: {},
        state: 'sending',
        reserve: 'public',
      },
    ]);
    // Nobody else can send it, and a refusal is final: the code is gone.
    const [row] = await db.admin<{ id: string }>(`select id from app.messages`);
    expect(await begin(row!.id)).toEqual({ send: false });
    expect(await finish(row!.id, 'retry')).toMatchObject({ retry: false });
    expect((await message(row!.id)).state).toBe('failed');
  });
});

describe('webhooks', () => {
  const sent = async () => {
    const id = await queue();
    await begin(id);
    await finish(id, 'accepted', 'p1');
    return id;
  };
  const status = (state: string) => ({ key: `p1:${state}`, providerId: 'p1', state });

  it('moves forward only, whatever the order and however often', async () => {
    const id = await sent();
    await receive(status('read'), status('sent'));
    await receive(status('read'), status('delivered'));
    expect((await message(id)).state).toBe('read');
    // Every step is kept once, the late ones too.
    expect(
      (await db.admin<{ state: string }>(`select state from app.message_events order by id`)).map(
        (e) => e.state,
      ),
    ).toEqual(['sending', 'accepted', 'read', 'sent', 'delivered']);
  });

  it('lets delivery outweigh a failure, but not the other way round', async () => {
    const id = await sent();
    await receive({ ...status('failed'), reason: 'meta_131026' }, status('sent'));
    expect(await message(id)).toMatchObject({ state: 'failed', reason: 'meta_131026' });
    expect(await topics()).toContain('alert.message_failed');
    await receive(status('delivered'));
    expect((await message(id)).state).toBe('delivered');
  });

  it('waits when the report comes before the answer to our own call', async () => {
    const id = await queue();
    await begin(id);
    expect(await receive(status('delivered'))).toBe(0);
    await finish(id, 'accepted', 'p1');
    expect((await message(id)).state).toBe('accepted');
    expect(await service(`api.sweep_messages()`)).toMatchObject({ events: 1 });
    expect((await message(id)).state).toBe('delivered');
  });

  it('gives up after a day on a message that is not ours, and forgets the content', async () => {
    await receive({ ...status('sent'), providerId: 'stranger' });
    await db.admin(`update app.webhook_events set received_at = now() - interval '25 hours'`);
    await service(`api.sweep_messages()`);
    expect(
      await db.admin(`select data, processed_at is null as open from app.webhook_events`),
    ).toEqual([{ data: null, open: false }]);
  });

  it('keeps an answer with the message it belongs to, and gives it no meaning', async () => {
    const id = await sent();
    const reply = { kind: 'reply', from: PHONE, text: 'موافق' };
    await receive(
      { ...reply, key: 'r1', providerId: 'r1', quotedId: 'p1', button: 'agree' },
      { ...reply, key: 'r2', providerId: 'r2' },
    );
    expect(
      await db.admin(`select message_id, button from app.message_replies order by provider_id`),
    ).toEqual([
      { message_id: id, button: 'agree' },
      { message_id: null, button: null },
    ]);
    expect(await db.admin(`select 1 from app.message_stops`)).toEqual([]);
  });

  it.each(['إيقاف', ' ايقاف. ', 'STOP'])('stops after "%s"', async (text) => {
    await receive({ kind: 'reply', key: 'r', providerId: 'r', from: PHONE, text });
    expect((await begin(await queue())).send).toBe(false);
  });

  it('knows who wants to stop from the message they answered, when Meta hides the number', async () => {
    await sent();
    const stop = { kind: 'reply', key: 'r', providerId: 'r', fromId: 'EG.1', text: 'إيقاف' };
    await receive({ ...stop, quotedId: 'p1' });
    expect(await db.admin(`select recipient from app.message_stops`)).toEqual([
      { recipient: PHONE },
    ]);
    expect(await db.admin(`select sender, sender_id from app.message_replies`)).toEqual([
      { sender: null, sender_id: 'EG.1' },
    ]);
  });

  it('goes on after an event that cannot be processed', async () => {
    const id = await sent();
    const bad = { key: 'bad', providerId: 'p1', state: 'sent', at: 'not a time' };
    expect(await receive(bad, status('delivered'))).toBe(1);
    expect((await message(id)).state).toBe('delivered');
    expect(
      await db.admin(`select event_key from app.webhook_events where processed_at is null`),
    ).toEqual([{ event_key: 'bad' }]);
  });

  it('asks a person when Meta hides who wants to stop', async () => {
    await receive({ kind: 'reply', key: 'r', providerId: 'r', text: 'إيقاف' });
    expect(await topics()).toEqual(['alert.message_stop_unmatched']);
  });
});
