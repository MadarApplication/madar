import {
  type ChannelId,
  LogChannel,
  type MessageChannel,
  resendChannel,
  resendWebhooks,
  type WebhookSource,
  whatsappChannel,
  whatsappWebhooks,
} from '@madar/messaging';
import type { Env, WorkerEnv } from './env';

export type Channels = Record<ChannelId, MessageChannel>;

/** Anyone else is refused before a request is made. */
export function onlyTo(allowed: readonly string[], channel: MessageChannel): MessageChannel {
  return {
    id: channel.id,
    send: (message) =>
      allowed.includes(message.to)
        ? channel.send(message)
        : Promise.resolve({ status: 'failed', retryable: false, reason: 'not_on_allow_list' }),
  };
}

/** `readEnv` has checked that each chosen provider has all its settings. */
export function channelsOf(env: WorkerEnv, print: (line: string) => void): Channels {
  const guard = (channel: MessageChannel) =>
    env.APP_ENV === 'production' ? channel : onlyTo(env.MESSAGE_ALLOW_LIST ?? [], channel);
  // On a developer's machine every number is made up. A shared log shows only the listed ones.
  const printed = (channel: MessageChannel) =>
    env.APP_ENV === 'development' ? channel : guard(channel);
  return {
    whatsapp:
      env.WHATSAPP_PROVIDER === 'meta'
        ? guard(
            whatsappChannel({
              phoneNumberId: env.META_PHONE_NUMBER_ID!,
              accessToken: env.META_ACCESS_TOKEN!,
            }),
          )
        : printed(new LogChannel('whatsapp', print)),
    email:
      env.EMAIL_PROVIDER === 'resend'
        ? guard(resendChannel({ apiKey: env.RESEND_API_KEY!, from: env.EMAIL_FROM! }))
        : printed(new LogChannel('email', print)),
  };
}

export interface Webhooks {
  meta?: WebhookSource;
  resend?: WebhookSource;
}

/** A provider that is not in use has no address here. */
export const webhooksOf = (env: Env): Webhooks => ({
  ...(env.WHATSAPP_PROVIDER === 'meta' && {
    meta: whatsappWebhooks({
      appSecret: env.META_APP_SECRET!,
      phoneNumberId: env.META_PHONE_NUMBER_ID!,
    }),
  }),
  ...(env.EMAIL_PROVIDER === 'resend' && {
    resend: resendWebhooks({ secret: env.RESEND_WEBHOOK_SECRET! }),
  }),
});

/** Resend bills by the month, so only WhatsApp counts against the daily budget. */
export const costOf = (channel: ChannelId, env: WorkerEnv) =>
  channel === 'whatsapp' ? env.WHATSAPP_COST_PIASTRES : 0;
