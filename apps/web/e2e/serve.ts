/** Starts the local backend and the built site, and keeps the API's log for the tests to read. */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEMO, startLocalBackend } from './local-backend.ts';

const web = fileURLToPath(new URL('../', import.meta.url));
mkdirSync(`${web}test-results`, { recursive: true });
const log = createWriteStream(`${web}test-results/server.log`);

// The preview logs in with made-up numbers, which belong to strangers. Nothing here may be real.
const settings = `${web}dist/madar_api/.dev.vars`;
if (
  existsSync(settings) &&
  /^\s*\w+_PROVIDER\s*=\s*(?!["']?log\b)/m.test(readFileSync(settings, 'utf8'))
) {
  throw new Error(
    'Set the message providers back to `log` in apps/api/.dev.vars, then build again',
  );
}

await startLocalBackend(54321);
process.stdout.write(
  `Public site   http://localhost:4300\nStaff site    http://staff.localhost:4300\nDesign        http://staff.localhost:4300/design\nStaff phones  ${Object.entries(
    DEMO.staff,
  )
    .map(([phone, roles]) => `${phone.replace('+20', '0')} (${roles.join()})`)
    .join(', ')}\n`,
);

const wrangler = spawn(
  process.execPath,
  [
    `${web}node_modules/wrangler/bin/wrangler.js`,
    ...['dev', '--config', 'dist/server/wrangler.json', '--config', 'dist/madar_api/wrangler.json'],
    ...['--port', '4300', '--ip', '127.0.0.1', '--show-interactive-dev-session=false'],
  ],
  {
    cwd: web,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  },
);
wrangler.stdout.pipe(log);
// Login codes are shown here as well, because nothing is really sent.
wrangler.stdout.on('data', (chunk: Buffer) => {
  const code = /\[whatsapp → .*/.exec(chunk.toString())?.[0];
  if (code) process.stdout.write(`${code}\n`);
});
wrangler.stderr.pipe(log);
wrangler.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM', 'exit'] as const)
  process.on(signal, () => wrangler.kill());
