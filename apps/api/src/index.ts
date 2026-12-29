import { connect } from 'cloudflare:sockets';
import { LogChannel } from '@madar/messaging';
import { createApp } from './app';
import { type Env, readEnv } from './env';
import { clamdScanner } from './gateways/clamd';
import { type Scanner, ScannerUnavailable } from './gateways/ports';
import { supabaseAuth, supabaseDatabase, supabaseFiles } from './gateways/supabase';
import { createLogger } from './lib/logger';

let app: ReturnType<typeof createApp> | undefined;

function start(raw: unknown) {
  const env = readEnv(raw);
  return createApp({
    env,
    log: createLogger((level, line) => console[level](line)),
    // The only channel until decision D-20. `readEnv` rejects it outside development.
    sms: new LogChannel((line) => console.info(line)),
    files: supabaseFiles(env),
    scanner: scanner(env),
    database: ({ requestId }) => supabaseDatabase(env, requestId),
    auth: ({ clientIp }) => supabaseAuth(env, clientIp),
  });
}

/** When staging exists, its container port is passed to `clamdScanner` here (D-22). */
function scanner({ SCANNER_ADDRESS: address }: Env): Scanner {
  if (address) return clamdScanner(() => connect(address));
  return { scan: () => Promise.reject(new ScannerUnavailable('No scanner is configured')) };
}

export default {
  fetch(request, env, ctx) {
    app ??= start(env);
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler;
