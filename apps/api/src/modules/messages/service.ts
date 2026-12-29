import {
  type Catalogue,
  catalogue,
  type ChannelId,
  render,
  type SendResult,
} from '@madar/messaging';
import { type Channels, costOf } from '../../channels';
import type { WorkerEnv } from '../../env';
import type { Database } from '../../gateways/ports';
import type { Log } from '../../lib/logger';

export type ServiceDatabase = Pick<Database, 'asService'>;

export interface Tools {
  env: WorkerEnv;
  log: Log;
  channels: Channels;
  db: ServiceDatabase;
  /** Tests add message types that no module has yet. */
  texts?: Catalogue;
}

export function finishSend(db: ServiceDatabase, id: string, result: SendResult) {
  return db.asService<{ retry: boolean; attempts: number }>('finish_message_send', {
    p_message: id,
    p_result: result.status === 'failed' && result.retryable ? 'retry' : result.status,
    p_provider_id: result.status === 'accepted' ? result.providerId : null,
    p_reason: result.status === 'accepted' ? null : result.reason,
  });
}

type Order =
  | { send: false }
  | { send: true; type: string; channel: ChannelId; to: string; params: Record<string, string> };

/** Sends one queued message, if it should still go. Null: finished. Otherwise: seconds to wait. */
export async function deliver(tools: Tools, id: string): Promise<number | null> {
  const { env, log, channels, db, texts = catalogue } = tools;
  const order = await db.asService<Order>('begin_message_send', {
    p_message: id,
    p_costs: { whatsapp: costOf('whatsapp', env), email: costOf('email', env) },
  });
  if (!order.send) return null;
  let result: SendResult;
  try {
    const content = render(order.type, order.channel, order.params, texts);
    result = await channels[order.channel].send({ id, to: order.to, content });
  } catch (error) {
    // Our own mistake, found before anything left. Trying again would not help.
    log('error', 'message.not_sent', { messageId: id, error });
    result = { status: 'failed', retryable: false, reason: 'internal' };
  }
  if (result.status !== 'accepted') {
    log('error', 'message.send_failed', { messageId: id, reason: result.reason });
  }
  const { retry, attempts } = await finishSend(db, id, result);
  return retry ? 30 * 4 ** (attempts - 1) : null;
}

/** Hands waiting messages to the queue. An id may arrive twice; a message is still sent once. */
export async function dispatch(db: ServiceDatabase, queue: Queue<QueuedMessage>) {
  const rows = await db.asService<{ id: number; messageId: string }[]>('claim_outbox');
  if (!rows.length) return 0;
  await queue.sendBatch(rows.map(({ messageId }) => ({ body: { messageId } })));
  await db.asService('mark_outbox_sent', { p_ids: rows.map((row) => row.id) });
  return rows.length;
}

/** Queues see ids only (T-22). */
export interface QueuedMessage {
  messageId: string;
}
