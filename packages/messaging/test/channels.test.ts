import { describe, expect, it } from 'vitest';
import {
  LogChannel,
  type MessageChannel,
  type OutgoingMessage,
  render,
  resendChannel,
  whatsappChannel,
} from '../src';
import type { Fetch } from '../src/http';

const ID = '5f0c7a52-7a3c-4a53-9a0e-0f6b1c2d3e4f';
const code: OutgoingMessage = {
  id: ID,
  to: '+201000000000',
  content: render('login_code', 'whatsapp', { code: '123456' }),
};
const email: OutgoingMessage = {
  id: ID,
  to: 'demo@example.com',
  content: { kind: 'email', subject: 'تجربة', text: 'نص' },
};
type Answer = readonly [status: number, body: unknown];
const answers =
  (...[status, body]: Answer): Fetch =>
  async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

/** What the rest of the system relies on, whoever the provider is (ADR-013). */
const providers = [
  {
    name: 'WhatsApp',
    message: code,
    make: (fetcher: Fetch) =>
      whatsappChannel({ phoneNumberId: '1', accessToken: 'secret' }, fetcher),
    ok: { messages: [{ id: 'given' }] },
    no: [400, { error: { code: 131026, message: 'to +201000000000' } }] as Answer,
    later: [400, { error: { code: 130429 } }] as Answer,
    // Meta cannot recognise a repeated message, Resend can.
    lost: { status: 'unknown' },
  },
  {
    name: 'Resend',
    message: email,
    make: (fetcher: Fetch) => resendChannel({ apiKey: 'secret', from: 'a@example.com' }, fetcher),
    ok: { id: 'given' },
    no: [403, { name: 'validation_error', message: 'to demo@example.com' }] as Answer,
    later: [429, { name: 'rate_limit_exceeded' }] as Answer,
    lost: { status: 'failed', retryable: true },
  },
];

describe.each(providers)('$name', ({ message, make, ok, no, later, lost }) => {
  const send = (fetcher: Fetch): ReturnType<MessageChannel['send']> => make(fetcher).send(message);

  it('returns the id of the provider when the message was taken', async () => {
    expect(await send(answers(200, ok))).toEqual({ status: 'accepted', providerId: 'given' });
  });
  it('gives up on a clear refusal, without repeating personal data in the reason', async () => {
    const result = await send(answers(...no));
    expect(result).toMatchObject({ status: 'failed', retryable: false });
    expect(JSON.stringify(result)).not.toContain(message.to.slice(1));
  });
  it('may repeat what the provider refused only for now', async () => {
    expect(await send(answers(...later))).toMatchObject({ status: 'failed', retryable: true });
  });
  it.each<[string, Fetch]>([
    ['the connection breaks', async () => Promise.reject(new Error('reset'))],
    ['a proxy answers instead', answers(504, '<html>')],
    ['the answer has no id', answers(200, {})],
  ])('never claims success when %s', async (_name, fetcher) => {
    expect(await send(fetcher)).toMatchObject(lost);
  });
  it('refuses a content that belongs to the other channel', async () => {
    const other = message === code ? email : code;
    await expect(make(answers(200, ok)).send(other)).rejects.toThrow();
  });
});

it('sends Meta exactly the request that its documentation shows', async () => {
  const calls: [string, RequestInit][] = [];
  await whatsappChannel({ phoneNumberId: '777', accessToken: 'secret' }, async (url, init) => {
    calls.push([url, init]);
    return Response.json({ messages: [{ id: 'x' }] });
  }).send(code);
  const [url, init] = calls[0]!;
  expect(url).toBe('https://graph.facebook.com/v27.0/777/messages');
  expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret');
  expect(JSON.parse(init.body as string)).toEqual({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: '201000000000',
    type: 'template',
    template: {
      name: 'madar_login_code',
      language: { code: 'ar' },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: '123456' }] },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: '123456' }],
        },
      ],
    },
    biz_opaque_callback_data: ID,
  });
});

it('gives Resend the key that stops duplicates, and a tag that comes back in its events', async () => {
  const calls: RequestInit[] = [];
  await resendChannel({ apiKey: 'secret', from: 'a@example.com' }, async (_url, init) => {
    calls.push(init);
    return Response.json({ id: 'x' });
  }).send(email);
  expect(new Headers(calls[0]!.headers).get('idempotency-key')).toBe(ID);
  expect(JSON.parse(calls[0]!.body as string)).toMatchObject({
    to: ['demo@example.com'],
    tags: [{ name: 'message_id', value: ID }],
  });
});

it('writes the message in development', async () => {
  const lines: string[] = [];
  const result = await new LogChannel('whatsapp', (line) => lines.push(line)).send(code);
  expect(result).toEqual({ status: 'accepted', providerId: ID });
  expect(lines[0]).toMatch(/^\[whatsapp → \+201000000000\] .*123456/);
});

it('has no text for a type or a channel that was not agreed', () => {
  expect(() => render('login_code', 'email', { code: '1' })).toThrow(/no text/);
  expect(() => render('unknown', 'whatsapp', {})).toThrow(/no text/);
});
