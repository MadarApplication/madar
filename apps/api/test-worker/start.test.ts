import { env } from 'cloudflare:workers';
import { createExecutionContext, createMessageBatch, getQueueResult } from 'cloudflare:test';
import { createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';
import worker from '../src/worker';

type Bindings = Parameters<typeof worker.scheduled>[1];

const errors = vi.spyOn(console, 'error');
beforeEach(() => {
  errors.mockReset().mockImplementation(() => undefined);
  vi.stubGlobal('fetch', () => Promise.reject(new Error('down')));
});

// Runs inside workerd: proves that the second bundle and its queue settings load there. There is no
// database here, so this also shows what happens while it is down.
it('gives a message back to the queue while the database is down', async () => {
  const batch = createMessageBatch('madar-messages', [
    { id: '1', timestamp: new Date(), attempts: 1, body: { messageId: crypto.randomUUID() } },
  ]);
  const ctx = createExecutionContext();
  await worker.queue(batch, env as Bindings);
  const result = await getQueueResult(batch, ctx);
  expect(result.explicitAcks).toEqual([]);
  expect(result.retryMessages).toMatchObject([{ msgId: '1' }]);
});

it('survives a minute in which every job fails', async () => {
  const ctx = createExecutionContext();
  await worker.scheduled(createScheduledController(), env as Bindings);
  await waitOnExecutionContext(ctx);
  expect(errors).toHaveBeenCalledTimes(10);
});
