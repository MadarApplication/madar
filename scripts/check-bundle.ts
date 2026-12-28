/** Fails when anything the browser downloads mentions a server-only setting, or grows too large. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = 'apps/web/dist/client';
const FORBIDDEN =
  /SUPABASE_|OTP_HMAC|META_APP_SECRET|META_ACCESS_TOKEN|SMS_PROVIDER_KEY|sb_secret_|service_role/;
const MAX_SCRIPT_KB = 130;

const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name));
const problems: string[] = [];
if (!files.some((f) => f.endsWith('.js')))
  problems.push(`No scripts in ${root}. Run the build first.`);

let largest = 0;
for (const file of files) {
  if (/(^|[\\/])\.(env|dev\.vars)/.test(file)) problems.push(`${file}: a settings file is public`);
  if (!/\.(js|css|html|json|map)$/.test(file)) continue;
  const text = readFileSync(file);
  if (FORBIDDEN.test(text.toString())) problems.push(`${file}: mentions a server-only setting`);
  if (file.endsWith('.js')) {
    const kb = gzipSync(text).length / 1024;
    largest = Math.max(largest, kb);
    if (kb > MAX_SCRIPT_KB)
      problems.push(`${file}: ${kb.toFixed(0)} KB compressed, limit ${MAX_SCRIPT_KB}`);
  }
}
if (problems.length > 0) {
  process.stderr.write(`${problems.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(
  `${files.length} public files checked. Largest script: ${largest.toFixed(0)} KB compressed.\n`,
);
