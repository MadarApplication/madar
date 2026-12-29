import type { WebhookSource } from '@madar/messaging';
import { bodyLimit } from 'hono/body-limit';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { ApiError } from '../../lib/api-error';
import { createRouter } from '../../lib/openapi';
import { sameText } from '../../lib/crypto';

/** Meta sends at most 3 MB. */
const limit = bodyLimit({
  maxSize: 3 * 1024 * 1024,
  onError: () => {
    throw new ApiError('BAD_REQUEST');
  },
});

/** Checks, stores, answers. The provider repeats everything that does not get a 200. */
async function receive(c: Context<AppContext>, source: WebhookSource | undefined) {
  if (!source) throw new ApiError('NOT_FOUND');
  const { requestId, db, services } = c.var;
  const body = new Uint8Array(await c.req.arrayBuffer());
  if (!(await source.verify(c.req.raw.headers, body))) {
    services.log('warn', 'webhook.bad_signature', { requestId, provider: source.provider });
    throw new ApiError('FORBIDDEN');
  }
  const events = await source.parse(c.req.raw.headers, body);
  await db.asService('receive_webhook', { p_provider: source.provider, p_events: events });
  // If this fails, the worker does it within a minute.
  c.executionCtx.waitUntil(
    db
      .asService('process_webhook_events')
      .catch((error: unknown) =>
        services.log('error', 'webhook.not_processed', { requestId, error }),
      ),
  );
  return c.body(null, 200);
}

export const webhookRoutes = createRouter();
webhookRoutes.get('/webhooks/whatsapp', async (c) => {
  const { env, webhooks } = c.var.services;
  if (!webhooks.meta || !env.META_VERIFY_TOKEN) throw new ApiError('NOT_FOUND');
  const token = c.req.query('hub.verify_token') ?? '';
  const challenge = c.req.query('hub.challenge') ?? '';
  const ours = await sameText(token, env.META_VERIFY_TOKEN);
  // Digits only, so that nobody can make this address show a text of their choice.
  if (!ours || c.req.query('hub.mode') !== 'subscribe' || !/^\d{1,32}$/.test(challenge)) {
    throw new ApiError('FORBIDDEN');
  }
  return c.text(challenge);
});
webhookRoutes.post('/webhooks/whatsapp', limit, (c) => receive(c, c.var.services.webhooks.meta));
webhookRoutes.post('/webhooks/resend', limit, (c) => receive(c, c.var.services.webhooks.resend));
