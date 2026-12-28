export interface OutgoingMessage {
  to: string;
  body: string;
  /** The same key never sends twice, where the provider supports it. */
  idempotencyKey: string;
}

export type SendResult =
  /** The provider took the message. This is not proof of delivery. */
  | { status: 'accepted'; providerId: string }
  | { status: 'failed'; retryable: boolean; reason: string };

/** One way of reaching a phone. Each provider is one implementation (ADR-013). */
export interface MessageChannel {
  readonly id: 'sms' | 'whatsapp';
  send(message: OutgoingMessage): Promise<SendResult>;
}
