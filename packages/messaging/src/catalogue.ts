import type { ChannelId, MessageContent } from './channel';

type Params = Record<string, string>;
export type Catalogue = Record<
  string,
  Partial<Record<ChannelId, (params: Params) => MessageContent>>
>;

const text = (value: string) => ({ type: 'text' as const, text: value });
const payload = (value: string) => ({ type: 'payload' as const, payload: value });

/**
 * How each row of `app.message_types` looks on each channel. A test keeps the two lists equal.
 * WhatsApp shows the text that Meta approved under this name. For login codes Meta writes the whole
 * text itself, so the sentence of the specification cannot be used there.
 */
export const catalogue: Catalogue = {
  // BR-47 to BR-50. The wording around the values is Meta's approved copy, not yet written (L-04).
  ack_disclosure: {
    whatsapp: ({ property = '', commission = '', example = '' }) => ({
      kind: 'template',
      name: 'madar_viewing_ack',
      language: 'ar',
      components: [
        { type: 'body', parameters: [text(property), text(commission), text(example)] },
        // "موافق": the reply quotes this message, which is what makes it count.
        { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [payload('ack')] },
      ],
    }),
  },
  // Spec §4: day, time, public meeting point and the attendance code. Never the address (BR-30).
  // Meta may read the code as a one-time code and refuse the text; not submitted yet.
  viewing_confirmed: {
    whatsapp: ({ date = '', time = '', meeting_point = '', code = '' }) => ({
      kind: 'template',
      name: 'madar_viewing_confirmed',
      language: 'ar',
      components: [
        { type: 'body', parameters: [text(date), text(time), text(meeting_point), text(code)] },
      ],
    }),
  },
  // Spec §4. To the referrer only, with nothing about the owner.
  referral_received: {
    whatsapp: ({ ref = '' }) => ({
      kind: 'template',
      name: 'madar_referral_received',
      language: 'ar',
      components: [{ type: 'body', parameters: [text(ref)] }],
    }),
  },
  // BR-69 and D-21: the terms with two reply buttons and no code. The approved copy, with the link to
  // the full terms, is Meta's and not yet written (L-04). The replies quote this message.
  owner_consent: {
    whatsapp: ({ property = '', commission = '', example = '', term = '' }) => ({
      kind: 'template',
      name: 'madar_owner_consent',
      language: 'ar',
      components: [
        {
          type: 'body',
          parameters: [text(property), text(commission), text(example), text(term)],
        },
        { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [payload('agree')] },
        { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [payload('refuse')] },
      ],
    }),
  },
  // BR-35: the owner confirms the broker from their own number.
  owner_representation: {
    whatsapp: ({ broker = '', property = '' }) => ({
      kind: 'template',
      name: 'madar_owner_representation',
      language: 'ar',
      components: [
        { type: 'body', parameters: [text(broker), text(property)] },
        { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [payload('agree')] },
        { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [payload('refuse')] },
      ],
    }),
  },
  // Spec §4. Day and hour, and nothing about the client (BR-21).
  owner_viewing: {
    whatsapp: ({ date = '', time = '' }) => ({
      kind: 'template',
      name: 'madar_owner_viewing',
      language: 'ar',
      components: [{ type: 'body', parameters: [text(date), text(time)] }],
    }),
  },
  login_code: {
    whatsapp: ({ code = '' }) => ({
      kind: 'template',
      name: 'madar_login_code',
      language: 'ar',
      components: [
        { type: 'body', parameters: [text(code)] },
        // The "copy code" button. Meta wants it as `url`, with the code a second time.
        { type: 'button', sub_type: 'url', index: '0', parameters: [text(code)] },
      ],
    }),
  },
};

export function render(
  type: string,
  channel: ChannelId,
  params: Params,
  from: Catalogue = catalogue,
): MessageContent {
  const content = from[type]?.[channel];
  if (!content) throw new Error(`There is no text for ${type} on ${channel}`);
  return content(params);
}
