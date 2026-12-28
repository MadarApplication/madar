import type { MessageChannel, OutgoingMessage, SendResult } from './channel';

/**
 * Development only: prints the message, code included, instead of sending it.
 * The API refuses to start with this channel in any other environment.
 */
export class LogChannel implements MessageChannel {
  readonly id = 'sms';
  constructor(private readonly write: (line: string) => void) {}

  send(message: OutgoingMessage): Promise<SendResult> {
    this.write(`[sms → ${message.to}] ${message.body}`);
    return Promise.resolve({ status: 'accepted', providerId: message.idempotencyKey });
  }
}
