import { z } from 'zod';
import type { MessageChannel, SendResult, WebhookEvent, WebhookSource } from './channel';
import { type Fetch, post } from './http';
import { fingerprint, fromHex, hmacMatches, readJson, utf8 } from './signature';

/** https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes */
const PASSES_LATER = new Set([4, 80007, 130429, 131000, 131016, 131056]);

const accepted = z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) });
const refused = z.object({ error: z.object({ code: z.number() }) });

export function whatsappChannel(
  config: { phoneNumberId: string; accessToken: string },
  fetcher: Fetch = (url, init) => fetch(url, init),
): MessageChannel {
  return {
    id: 'whatsapp',
    async send({ id, to, content }): Promise<SendResult> {
      if (content.kind !== 'template') throw new Error('WhatsApp sends approved templates only');
      const { name, language, components } = content;
      const answer = await post(
        fetcher,
        `https://graph.facebook.com/v27.0/${config.phoneNumberId}/messages`,
        { authorization: `Bearer ${config.accessToken}` },
        {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: to.replace('+', ''),
          type: 'template',
          template: { name, language: { code: language }, components },
          biz_opaque_callback_data: id,
        },
      );
      // Meta has no protection against duplicates, so only a clear refusal may be repeated.
      if (!answer) return { status: 'unknown', reason: 'no_answer' };
      const error = refused.safeParse(answer.json);
      if (error.success) {
        const { code } = error.data.error;
        const retryable = PASSES_LATER.has(code) || answer.status === 429;
        return { status: 'failed', retryable, reason: `meta_${code}` };
      }
      const taken = accepted.safeParse(answer.json);
      if (answer.status < 300 && taken.success) {
        return { status: 'accepted', providerId: taken.data.messages[0]!.id };
      }
      if (answer.status === 429)
        return { status: 'failed', retryable: true, reason: 'meta_http_429' };
      return { status: 'unknown', reason: `meta_http_${answer.status}` };
    },
  };
}

const time = z
  .string()
  .regex(/^\d{9,11}$/)
  .transform((seconds) => new Date(Number(seconds) * 1000).toISOString());
const change = z.object({
  field: z.string(),
  value: z.object({
    metadata: z.object({ phone_number_id: z.string() }),
    statuses: z.array(z.unknown()).default([]),
    messages: z.array(z.unknown()).default([]),
  }),
});
const envelope = z.object({
  entry: z.array(z.object({ changes: z.array(z.unknown()) })),
});
const statusItem = z.object({
  id: z.string().min(1).max(200),
  status: z.enum(['sent', 'delivered', 'read', 'failed']),
  timestamp: time,
  biz_opaque_callback_data: z.string().optional(),
  errors: z.array(z.object({ code: z.number() })).optional(),
});
const messageItem = z.object({
  id: z.string().min(1).max(200),
  from: z
    .string()
    .regex(/^[1-9]\d{7,14}$/)
    .optional(),
  from_user_id: z.string().max(200).optional(),
  timestamp: time,
  context: z.object({ id: z.string().optional() }).optional(),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ payload: z.string().optional(), text: z.string().optional() }).optional(),
  interactive: z
    .object({ button_reply: z.object({ id: z.string(), title: z.string() }).optional() })
    .optional(),
});
const uuid = z.uuid();

export function whatsappWebhooks(config: {
  appSecret: string;
  phoneNumberId: string;
}): WebhookSource {
  return {
    provider: 'meta',
    async verify(headers, body) {
      const [, hex] =
        /^sha256=([0-9a-f]{64})$/i.exec(headers.get('x-hub-signature-256') ?? '') ?? [];
      return hex ? hmacMatches(utf8(config.appSecret), fromHex(hex), body) : false;
    },
    async parse(_headers, body) {
      const hash = await fingerprint(body);
      const events: WebhookEvent[] = [];
      const other = (type: string) =>
        events.push({ key: `${hash}:${events.length}`, kind: 'other', type: type.slice(0, 60) });
      const parsed = envelope.safeParse(readJson(body));
      if (!parsed.success) other('unreadable');
      // One request can carry up to 1000 updates.
      for (const raw of parsed.data?.entry.flatMap((e) => e.changes) ?? []) {
        const known = change.safeParse(raw);
        if (!known.success || known.data.field !== 'messages') {
          other('unknown_change');
          continue;
        }
        const { value } = known.data;
        // The same Meta app may serve a second number that is not ours.
        if (value.metadata.phone_number_id !== config.phoneNumberId) {
          other('another_number');
          continue;
        }
        for (const item of value.statuses) {
          const status = statusItem.safeParse(item);
          if (!status.success) {
            other('unknown_status');
            continue;
          }
          const s = status.data;
          const callback = uuid.safeParse(s.biz_opaque_callback_data);
          const code = s.errors?.[0]?.code;
          events.push({
            // All states of one message share its id.
            key: `${s.id}:${s.status}`,
            kind: 'status',
            messageId: callback.data ?? null,
            providerId: s.id,
            state: s.status,
            reason: code === undefined ? null : `meta_${code}`,
            at: s.timestamp,
          });
        }
        for (const item of value.messages) {
          const message = messageItem.safeParse(item);
          if (!message.success) {
            other('unknown_message');
            continue;
          }
          const m = message.data;
          const reply = m.interactive?.button_reply;
          events.push({
            key: m.id,
            kind: 'reply',
            providerId: m.id,
            from: m.from ? `+${m.from}` : null,
            fromId: m.from_user_id ?? null,
            quotedId: m.context?.id ?? null,
            button: m.button?.payload ?? reply?.id ?? null,
            text: (m.text?.body ?? m.button?.text ?? reply?.title)?.slice(0, 1000) ?? null,
            at: m.timestamp,
          });
        }
      }
      return events;
    },
  };
}
