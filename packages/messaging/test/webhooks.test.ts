import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resendWebhooks, whatsappWebhooks } from '../src';

const bytes = (value: unknown) =>
  new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const ID = '5f0c7a52-7a3c-4a53-9a0e-0f6b1c2d3e4f';

describe('Meta', () => {
  const meta = whatsappWebhooks({ appSecret: 'app-secret', phoneNumberId: '777' });
  const sign = (body: Uint8Array, secret = 'app-secret') =>
    new Headers({
      'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
    });
  const wrap = (value: object, number = '777') =>
    bytes({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '1',
          changes: [
            { field: 'messages', value: { metadata: { phone_number_id: number }, ...value } },
          ],
        },
      ],
    });
  const parse = (body: Uint8Array) => meta.parse(new Headers(), body);

  it('accepts only the exact bytes that were signed with our secret', async () => {
    const body = bytes('{"a":"\\u0645"}');
    expect(await meta.verify(sign(body), body)).toBe(true);
    // The same JSON written in another way is not the same bytes.
    expect(await meta.verify(sign(body), bytes('{"a":"م"}'))).toBe(false);
    expect(await meta.verify(sign(body, 'another'), body)).toBe(false);
    for (const header of ['', 'sha256=', 'sha256=zz', 'sha1=00'])
      expect(await meta.verify(new Headers({ 'x-hub-signature-256': header }), body)).toBe(false);
    expect(await meta.verify(new Headers(), body)).toBe(false);
  });

  it('reads several updates from one request, and tells the states of one message apart', async () => {
    const status = { id: 'wamid.1', timestamp: '1750030073', biz_opaque_callback_data: ID };
    const events = await parse(
      wrap({
        statuses: [
          { ...status, status: 'sent' },
          { ...status, status: 'delivered', recipient_id: '201000000000' },
          { ...status, status: 'failed', errors: [{ code: 131049, title: 'x' }] },
        ],
      }),
    );
    expect(events).toMatchObject([
      { key: 'wamid.1:sent', kind: 'status', messageId: ID, state: 'sent', reason: null },
      { key: 'wamid.1:delivered', at: '2025-06-15T23:27:53.000Z' },
      { key: 'wamid.1:failed', state: 'failed', reason: 'meta_131049' },
    ]);
    // Phones are not needed to find the message, so they are not kept.
    expect(JSON.stringify(events)).not.toContain('201000000000');
  });

  it('reads answers with the message they belong to, even when Meta hides the number', async () => {
    const events = await parse(
      wrap({
        messages: [
          {
            id: 'wamid.2',
            from: '201000000000',
            timestamp: '1750030073',
            type: 'button',
            context: { id: 'wamid.1' },
            button: { payload: 'agree', text: 'موافق' },
          },
          {
            id: 'wamid.3',
            from_user_id: 'EG.1',
            timestamp: '1750030073',
            type: 'text',
            text: { body: 'إيقاف' },
          },
        ],
      }),
    );
    expect(events).toMatchObject([
      { kind: 'reply', from: '+201000000000', quotedId: 'wamid.1', button: 'agree' },
      { kind: 'reply', from: null, fromId: 'EG.1', quotedId: null, button: null, text: 'إيقاف' },
    ]);
  });

  it('never fails on content that it does not know, and keeps none of it', async () => {
    const strange = [
      bytes('not json'),
      bytes([]),
      bytes({ entry: [{ changes: [{ field: 'x' }] }] }),
      wrap({ statuses: [{ id: 'a', status: 'played', timestamp: '1750030073' }, 5] }),
      wrap({ messages: [{ id: 'secret', from: 'DROP TABLE', timestamp: '1750030073' }] }),
      wrap({ statuses: [{ id: 'a', status: 'sent', timestamp: '1750030073' }] }, 'not-ours'),
    ];
    for (const body of strange) {
      const events = await parse(body);
      expect(events.length).toBeGreaterThan(0);
      expect(events.every((e) => e.kind === 'other')).toBe(true);
      expect(new Set(events.map((e) => e.key)).size).toBe(events.length);
      expect(JSON.stringify(events)).not.toMatch(/secret|DROP/);
      // The same request again gives the same keys, so it is recognised.
      expect(await parse(body)).toEqual(events);
    }
  });
});

describe('Resend', () => {
  // The published example of Svix, which signs for Resend.
  const secret = 'whsec_plJ3nmyCDGBKInavdOK15jsl';
  const body = bytes('{"event_type":"ping","data":{"success":true}}');
  const headers = (over: Record<string, string> = {}) =>
    new Headers({
      'svix-id': 'msg_loFOjxBNrRLzqYUf',
      'svix-timestamp': '1731705121',
      'svix-signature': 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
      ...over,
    });
  const at = (seconds: number) => resendWebhooks({ secret }, () => seconds * 1000);

  it('accepts the published example, and nothing changed or old', async () => {
    expect(await at(1731705121).verify(headers(), body)).toBe(true);
    expect(await at(1731705121 + 301).verify(headers(), body)).toBe(false);
    expect(await at(1731705121).verify(headers({ 'svix-id': 'other' }), body)).toBe(false);
    expect(await at(1731705121).verify(headers(), bytes('{}'))).toBe(false);
    expect(await at(1731705121).verify(new Headers(), body)).toBe(false);
  });

  it('accepts one right signature among several while a secret is replaced', async () => {
    const good = headers().get('svix-signature')!;
    const both = headers({ 'svix-signature': `v1,AAAA v2,xx v1,%%% ${good}` });
    expect(await at(1731705121).verify(both, body)).toBe(true);
  });

  it('turns its events into our states', async () => {
    const read = (type: string, tags?: object) =>
      at(0).parse(
        headers(),
        bytes({
          type,
          created_at: '2026-02-22T23:41:12.126Z',
          data: { email_id: 'e1', to: ['demo@example.com'], tags },
        }),
      );
    expect(await read('email.delivered', { message_id: ID })).toEqual([
      {
        key: 'msg_loFOjxBNrRLzqYUf',
        kind: 'status',
        messageId: ID,
        providerId: 'e1',
        state: 'delivered',
        reason: null,
        at: '2026-02-22T23:41:12.126Z',
      },
    ]);
    expect(await read('email.bounced', { message_id: 'not-an-id' })).toMatchObject([
      { state: 'failed', reason: 'email_bounced', messageId: null },
    ]);
    for (const type of ['email.opened', 'toString'])
      expect(await read(type)).toMatchObject([{ kind: 'other', type }]);
  });
});
