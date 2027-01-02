import { createApp } from './app';
import { channelsOf, webhooksOf } from './channels';
import { readEnv } from './env';
import { scannerOf } from './gateways/scanner';
import { turnstile } from './gateways/turnstile';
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
    humanCheck: env.TURNSTILE_SECRET
      ? turnstile(
          env.TURNSTILE_SECRET,
          env.APP_ENV === 'development' ? null : new URL(env.PUBLIC_BASE_URL).hostname,
        )
      : null,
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
