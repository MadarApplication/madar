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

/** `readEnv` has checked that each chosen provider has all its settings. */
export function channelsOf(env: WorkerEnv, print: (line: string) => void): Channels {
  return {
    whatsapp:
      env.WHATSAPP_PROVIDER === 'meta'
        ? whatsappChannel({
            phoneNumberId: env.META_PHONE_NUMBER_ID!,
            accessToken: env.META_ACCESS_TOKEN!,
          })
        : new LogChannel('whatsapp', print),
    email:
      env.EMAIL_PROVIDER === 'resend'
        ? resendChannel({ apiKey: env.RESEND_API_KEY!, from: env.EMAIL_FROM! })
        : new LogChannel('email', print),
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
