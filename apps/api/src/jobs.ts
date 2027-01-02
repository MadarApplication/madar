import type { Services } from './context';
import { copySeals, type SealStore } from './modules/audit/seal-copy';
import { scanWaiting } from './modules/documents/scan';
import { deliver, dispatch, type QueuedMessage, type Tools } from './modules/messages/service';

export type JobTools = Tools &
  Pick<Services, 'files' | 'scanner'> & {
    /** Null where no bucket is bound. */
    seals: SealStore | null;
  };

/**
 * Messages that failed too often to even be tried, for example while the database was down. An
 * environment may add its own name after this one.
 */
export const FAILED_QUEUE = 'madar-messages-failed';

export async function consume(
  tools: JobTools,
  batch: Pick<MessageBatch<QueuedMessage>, 'queue' | 'messages'>,
) {
  for (const message of batch.messages) {
    const { messageId } = message.body;
    try {
      if (batch.queue.startsWith(FAILED_QUEUE)) {
        await tools.db.asService('give_up_message', { p_message: messageId });
      } else {
        const wait = await deliver(tools, messageId);
        if (wait !== null) {
          message.retry({ delaySeconds: wait });
          continue;
        }
      }
      message.ack();
    } catch (error) {
      tools.log('error', 'message.job_failed', { messageId, error });
      message.retry({ delaySeconds: 60 });
    }
  }
}

/** Each job stands alone: one that fails does not stop the others. */
export async function everyMinute(tools: JobTools, queue: Queue<QueuedMessage>) {
  const { db, log } = tools;
  const jobs: Record<string, () => Promise<unknown>> = {
    dispatch: () => dispatch(db, queue),
    messages: () => db.asService('sweep_messages'),
    audit: () => db.asService('audit_upkeep'),
    ...(tools.seals && { sealCopies: () => copySeals(db, tools.seals!) }),
    reads: () => db.asService('watch_reads'),
    codes: () => db.asService('purge_expired_otp'),
    protections: () => db.asService('sweep_protections'),
    agreements: () => db.asService('sweep_agreements'),
    leases: () => db.asService('sweep_locks'),
    commission: () => db.asService('sweep_commission'),
    scans: async () => {
      const waiting = await db.asService<{ id: string; sha256: string }[]>('documents_to_scan');
      for (const document of waiting) {
        const outcome = await scanWaiting(tools, db, crypto.randomUUID(), document);
        // The next file would fail in the same way.
        if (outcome === 'unavailable') break;
      }
    },
  };
  for (const [job, run] of Object.entries(jobs)) {
    await run().catch((error: unknown) => log('error', 'job.failed', { job, error }));
  }
}
