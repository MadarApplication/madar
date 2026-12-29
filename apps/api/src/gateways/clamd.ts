import type { Bytes } from '../lib/file-check';
import { type Scanner, ScannerUnavailable, type ScanReport } from './ports';

/** A plain TCP connection. A Cloudflare socket, a container port and a Node socket all fit. */
export interface Connection {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close(): Promise<void>;
}

const TIMEOUT_MS = 90_000;
/** ClamAV publishes new signatures about once a day. Older ones would miss what is new. */
const MAX_SIGNATURE_AGE_DAYS = 7;
/** What ClamAV calls a PDF that nobody can read without its password. */
const LOCKED = 'Heuristics.Encrypted.PDF';

/**
 * Speaks the protocol of clamd, the ClamAV service. Only its exact words count as an answer.
 * Everything else, silence included, means that the file was not scanned.
 */
export function clamdScanner(
  connect: () => Connection,
  options: { maxSignatureAgeDays?: number; timeoutMs?: number } = {},
): Scanner {
  const { maxSignatureAgeDays = MAX_SIGNATURE_AGE_DAYS, timeoutMs = TIMEOUT_MS } = options;

  async function ask(command: string, file?: Bytes): Promise<string> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let connection: Connection | undefined;
    try {
      connection = connect();
      const { readable, writable } = connection;
      const answered = (async () => {
        // Both at once: clamd may answer and hang up before it has read the whole file.
        const [answer] = await Promise.all([readText(readable), send(writable, command, file)]);
        return answer;
      })();
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('no answer in time')), timeoutMs);
      });
      return await Promise.race([answered, late]);
    } catch (cause) {
      throw new ScannerUnavailable('ClamAV could not be asked', { cause });
    } finally {
      clearTimeout(timer);
      await connection?.close().catch(() => undefined);
    }
  }

  return {
    async scan(file): Promise<ScanReport> {
      const { engine, signaturesAt } = readVersion(await ask('VERSION'));
      const ageDays = (Date.now() - signaturesAt.getTime()) / 864e5;
      if (ageDays > maxSignatureAgeDays) {
        throw new ScannerUnavailable(`ClamAV signatures are ${Math.floor(ageDays)} days old`);
      }
      const answer = await ask('INSTREAM', file);
      const report = { engine, signaturesAt: signaturesAt.toISOString() };
      if (answer === 'stream: OK') return { ...report, verdict: 'clean', finding: null };
      const finding = /^stream: (.{1,200}) FOUND$/.exec(answer)?.[1];
      if (!finding) throw new ScannerUnavailable(`ClamAV did not scan: ${answer.slice(0, 100)}`);
      return { ...report, verdict: finding === LOCKED ? 'locked' : 'infected', finding };
    },
  };
}

/** For example `ClamAV 1.5.5/27886/Fri Dec 26 08:24:11 2026`. */
function readVersion(answer: string) {
  const [engine = '', signatures, published] = answer.split('/');
  const signaturesAt = new Date(`${published} UTC`);
  if (!engine.startsWith('ClamAV ') || Number.isNaN(signaturesAt.getTime())) {
    throw new ScannerUnavailable(`ClamAV has no signatures: ${answer.slice(0, 100)}`);
  }
  return { engine: `${engine}/${signatures}`, signaturesAt };
}

async function send(to: WritableStream<Uint8Array>, command: string, file?: Bytes) {
  const writer = to.getWriter();
  await writer.write(new TextEncoder().encode(`z${command}\0`));
  if (!file) return;
  const length = (n: number) => new Uint8Array(new Uint32Array([n]).buffer).reverse();
  const reader = file.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value.length === 0) continue;
    await writer.write(length(value.length));
    await writer.write(value);
  }
  await writer.write(length(0));
}

async function readText(from: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  const reader = from.getReader();
  let text = '';
  while (!text.includes('\0')) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  return text.replace(/\0[^]*$/, '').trim();
}
