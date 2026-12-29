import type { ChannelId, MessageContent } from './channel';

type Params = Record<string, string>;
export type Catalogue = Record<
  string,
  Partial<Record<ChannelId, (params: Params) => MessageContent>>
>;

const text = (value: string) => ({ type: 'text' as const, text: value });

/**
 * How each row of `app.message_types` looks on each channel. A test keeps the two lists equal.
 * WhatsApp shows the text that Meta approved under this name. For login codes Meta writes the whole
 * text itself, so the sentence of the specification cannot be used there.
 */
export const catalogue: Catalogue = {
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
