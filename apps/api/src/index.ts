import { createApp } from './app';
import { channelsOf, webhooksOf } from './channels';
import { readEnv } from './env';
import { scannerOf } from './gateways/scanner';
import { supabaseAuth, supabaseDatabase, supabaseFiles } from './gateways/supabase';
import { createLogger } from './lib/logger';

let app: ReturnType<typeof createApp> | undefined;

function start(raw: unknown) {
  const env = readEnv(raw);
  return createApp({
    env,
    log: createLogger((level, line) => console[level](line)),
    channels: channelsOf(env, (line) => console.info(line)),
    webhooks: webhooksOf(env),
    files: supabaseFiles(env),
    scanner: scannerOf(env),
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
