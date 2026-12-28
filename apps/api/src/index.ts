import { LogChannel } from '@madar/messaging';
import { createApp } from './app';
import { readEnv } from './env';
import { supabaseAuth, supabaseDatabase } from './gateways/supabase';
import { createLogger } from './lib/logger';

let app: ReturnType<typeof createApp> | undefined;

function start(raw: unknown) {
  const env = readEnv(raw);
  return createApp({
    env,
    log: createLogger((level, line) => console[level](line)),
    // The only channel until decision D-20. `readEnv` rejects it outside development.
    sms: new LogChannel((line) => console.info(line)),
    database: ({ requestId }) => supabaseDatabase(env, requestId),
    auth: ({ clientIp }) => supabaseAuth(env, clientIp),
  });
}

export default {
  fetch(request, env, ctx) {
    app ??= start(env);
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler;
