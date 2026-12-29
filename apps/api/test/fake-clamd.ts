import { createServer, type Server } from 'node:net';
import { Buffer } from './buffer.ts';

/**
 * The harmless string that every scanner reports as a virus. It is put together while the tests
 * run, because a computer's own protection may delete a file that contains it.
 */
export const eicar = () =>
  ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS', '-TEST-FILE!$H+H*'].join('');

/**
 * Speaks the protocol of ClamAV and knows only two findings. The real one is used in
 * test-supabase, so passing tests here say nothing about what ClamAV detects.
 */
export function startFakeClamd(port = 0): Promise<{ port: number; server: Server; state: State }> {
  const state: State = { signatures: new Date(), answer: null };
  const server = createServer((socket) => {
    let received = Buffer.alloc(0);
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => {
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf(0);
      if (end < 0) return;
      const command = received.subarray(0, end).toString();
      if (command === 'zVERSION') {
        const published = state.signatures
          .toUTCString()
          .replace(/^(\w+), (\d+) (\w+) (\d+) (.*) GMT$/, '$1 $3 $2 $5 $4');
        return void socket.end(`ClamAV 1.5.5/27886/${published}\0`);
      }
      if (command !== 'zINSTREAM') return void socket.end('UNKNOWN COMMAND\0');
      const file = readChunks(received.subarray(end + 1));
      if (!file) return;
      socket.end(`${state.answer ?? `stream: ${verdict(file)}`}\0`);
    });
  });
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve({ port: typeof address === 'object' ? address!.port : port, server, state });
    }),
  );
}
interface State {
  signatures: Date;
  /** Sent instead of a real answer. */
  answer: string | null;
}

/** Null until the final empty chunk has arrived. */
function readChunks(data: Buffer): Buffer | null {
  const parts: Buffer[] = [];
  let at = 0;
  while (at + 4 <= data.length) {
    const size = data.readUInt32BE(at);
    if (size === 0) return Buffer.concat(parts);
    parts.push(data.subarray(at + 4, at + 4 + size));
    at += 4 + size;
  }
  return null;
}
function verdict(file: Buffer): string {
  if (file.includes(eicar())) return 'Eicar-Test-Signature FOUND';
  return file.includes('/Encrypt') ? 'Heuristics.Encrypted.PDF FOUND' : 'OK';
}
