import { channelsOf } from './channels';
import { readWorkerEnv } from './env';
import { scannerOf } from './gateways/scanner';
import { serviceDatabase, supabaseFiles } from './gateways/supabase';
import { consume, everyMinute, type JobTools } from './jobs';
import { createLogger } from './lib/logger';
import type { QueuedMessage } from './modules/messages/service';

interface Bindings {
  MESSAGES: Queue<QueuedMessage>;
}

function start(raw: unknown): JobTools {
  const env = readWorkerEnv(raw);
  return {
    env,
    log: createLogger((level, line) => console[level](line)),
    channels: channelsOf(env, (line) => console.info(line)),
    files: supabaseFiles(env),
    scanner: scannerOf(env),
    // One id per run connects its log lines with what it writes in the audit log.
    db: serviceDatabase(env, crypto.randomUUID()),
  };
}

/** The second deployable, `madar-worker`: no public address, only the queue and the clock. */
export default {
  queue: (batch, env) => consume(start(env), batch),
  scheduled: (_event, env) => everyMinute(start(env), env.MESSAGES),
} satisfies ExportedHandler<Bindings, QueuedMessage>;
