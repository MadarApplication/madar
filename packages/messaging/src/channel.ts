export type TemplateComponent =
  | { type: 'body'; parameters: { type: 'text'; text: string }[] }
  | {
      type: 'button';
      sub_type: 'url' | 'quick_reply';
      index: string;
      parameters: ({ type: 'text'; text: string } | { type: 'payload'; payload: string })[];
    };

/** WhatsApp only takes texts that Meta approved before, by name. An email carries its own text. */
export type MessageContent =
  | { kind: 'template'; name: string; language: string; components: TemplateComponent[] }
  | { kind: 'email'; subject: string; text: string };

export interface OutgoingMessage {
  /** Our own id. Providers send it back in their events. */
  id: string;
  to: string;
  content: MessageContent;
}

export type SendResult =
  /** The provider took the message. This is not proof of delivery. */
  | { status: 'accepted'; providerId: string }
  /** The provider clearly refused. `retryable` means that the same message may pass later. */
  | { status: 'failed'; retryable: boolean; reason: string }
  /** No clear answer: it may have gone out. Never send it again. */
  | { status: 'unknown'; reason: string };

export type ChannelId = 'whatsapp' | 'email';

/** One way of reaching a person. Each provider is one implementation (ADR-013). */
export interface MessageChannel {
  readonly id: ChannelId;
  send(message: OutgoingMessage): Promise<SendResult>;
}

/** What a provider reports, in one shape. `key` is the same each time it reports the same thing. */
export type WebhookEvent =
  | {
      key: string;
      kind: 'status';
      messageId: string | null;
      providerId: string;
      state: 'sent' | 'delivered' | 'read' | 'failed';
      reason: string | null;
      at: string;
    }
  | {
      key: string;
      kind: 'reply';
      providerId: string;
      /** Meta may leave the number out. */
      from: string | null;
      /** Meta's own id of the person, which it always sends. */
      fromId: string | null;
      quotedId: string | null;
      button: string | null;
      text: string | null;
      at: string;
    }
  /** Something we do not use. Only its type is kept. */
  | { key: string; kind: 'other'; type: string };

export interface WebhookSource {
  readonly provider: 'meta' | 'resend';
  /** Checks the signature on the exact bytes that arrived, before anything reads them. */
  verify(headers: Headers, body: Uint8Array): Promise<boolean>;
  /** Never throws: a provider repeats what is refused, so unknown content becomes `other`. */
  parse(headers: Headers, body: Uint8Array): Promise<WebhookEvent[]>;
}
