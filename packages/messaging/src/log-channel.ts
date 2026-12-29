import type { ChannelId, MessageChannel, OutgoingMessage, SendResult } from './channel';

/**
 * Development only: prints the message, code included, instead of sending it.
 * The API refuses to start with this channel in any other environment.
 */
export class LogChannel implements MessageChannel {
  constructor(
    readonly id: ChannelId,
    private readonly write: (line: string) => void,
  ) {}

  send(message: OutgoingMessage): Promise<SendResult> {
    this.write(`[${this.id} → ${message.to}] ${JSON.stringify(message.content)}`);
    return Promise.resolve({ status: 'accepted', providerId: message.id });
  }
}
