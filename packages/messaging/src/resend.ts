import { z } from 'zod';
import type { MessageChannel, SendResult, WebhookEvent, WebhookSource } from './channel';
import { type Fetch, post } from './http';
import { fingerprint, fromBase64, hmacMatches, readJson, utf8 } from './signature';

/** https://resend.com/docs/api-reference/errors. Used-up quotas are not here: they last for hours. */
const PASSES_LATER = new Set([
  'rate_limit_exceeded',
  'concurrent_idempotent_requests',
  'application_error',
  'service_unavailable',
]);

const accepted = z.object({ id: z.string().min(1) });
const refused = z.object({ name: z.string().regex(/^[a-z_]{1,60}$/) });

export function resendChannel(
  config: { apiKey: string; from: string },
  fetcher: Fetch = (url, init) => fetch(url, init),
): MessageChannel {
  return {
    id: 'email',
    async send({ id, to, content }): Promise<SendResult> {
      if (content.kind !== 'email') throw new Error('A WhatsApp template cannot go by email');
      const answer = await post(
        fetcher,
        'https://api.resend.com/emails',
        // The same key never sends twice within 24 hours, so a missing answer may be tried again.
        { authorization: `Bearer ${config.apiKey}`, 'idempotency-key': id },
        {
          from: config.from,
          to: [to],
          subject: content.subject,
          text: content.text,
          tags: [{ name: 'message_id', value: id }],
        },
      );
      if (!answer) return { status: 'failed', retryable: true, reason: 'no_answer' };
      const taken = accepted.safeParse(answer.json);
      if (answer.status < 300 && taken.success) {
        return { status: 'accepted', providerId: taken.data.id };
      }
      const name = refused.safeParse(answer.json).data?.name;
      return {
        status: 'failed',
        retryable: name ? PASSES_LATER.has(name) : answer.status < 300 || answer.status >= 429,
        reason: `resend_${name ?? `http_${answer.status}`}`,
      };
    },
  };
}

const STATES = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.bounced': 'failed',
  'email.failed': 'failed',
  'email.suppressed': 'failed',
} as const;
const isKnown = (type: string): type is keyof typeof STATES => Object.hasOwn(STATES, type);

const event = z.object({
  type: z.string(),
  created_at: z.iso.datetime({ offset: true }),
  data: z.object({
    email_id: z.string().min(1).max(200),
    tags: z
      .object({ message_id: z.uuid().optional().catch(undefined) })
      .optional()
      .catch(undefined),
  }),
});

const TOLERANCE_SECONDS = 5 * 60;

/** Resend signs with Svix: https://docs.svix.com/receiving/verifying-payloads/how-manual */
export function resendWebhooks(
  config: { secret: string },
  now: () => number = Date.now,
): WebhookSource {
  const key = fromBase64(config.secret.replace(/^whsec_/, ''));
  return {
    provider: 'resend',
    async verify(headers, body) {
      const id = headers.get('svix-id');
      const sentAt = headers.get('svix-timestamp') ?? '';
      if (!id || !/^\d+$/.test(sentAt)) return false;
      // A copy of an old request stays valid for a few minutes only.
      if (Math.abs(now() / 1000 - Number(sentAt)) > TOLERANCE_SECONDS) return false;
      const head = utf8(`${id}.${sentAt}.`);
      const signed = new Uint8Array(head.length + body.length);
      signed.set(head);
      signed.set(body, head.length);
      // There are several while a secret is being replaced.
      for (const entry of (headers.get('svix-signature') ?? '').split(' ')) {
        const [version, signature] = entry.split(',');
        if (
          version === 'v1' &&
          signature &&
          (await hmacMatches(key, fromBase64(signature), signed))
        )
          return true;
      }
      return false;
    },
    async parse(headers, body): Promise<WebhookEvent[]> {
      const eventKey = headers.get('svix-id') ?? (await fingerprint(body));
      const parsed = event.safeParse(readJson(body));
      if (!parsed.success) return [{ key: eventKey, kind: 'other', type: 'unreadable' }];
      const { type, created_at, data } = parsed.data;
      if (!isKnown(type)) return [{ key: eventKey, kind: 'other', type: type.slice(0, 60) }];
      const state = STATES[type];
      return [
        {
          key: eventKey,
          kind: 'status',
          messageId: data.tags?.message_id ?? null,
          providerId: data.email_id,
          state,
          reason: state === 'failed' ? type.replace('.', '_') : null,
          at: created_at,
        },
      ];
    },
  };
}
