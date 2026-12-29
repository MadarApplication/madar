import { createHash } from 'node:crypto';
import type { DocumentType } from '@madar/contracts';

export type Bytes = ReadableStream<Uint8Array>;

const SIGNATURES: [DocumentType, number[]][] = [
  ['application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
];
const LONGEST = 8;

/**
 * Tells what a file really is from its first bytes. The name and the type that the browser sends
 * are only claims. Gives the whole file back, because a stream can be read once.
 */
export async function detectType(file: Bytes): Promise<{ type: DocumentType | null; file: Bytes }> {
  const reader = file.getReader();
  let head = new Uint8Array(0);
  let ended = false;
  while (!ended && head.length < LONGEST) {
    const { value, done } = await reader.read();
    ended = done;
    if (value) head = concat(head, value);
  }
  const type = SIGNATURES.find(([, bytes]) => bytes.every((b, i) => head[i] === b))?.[0] ?? null;
  return {
    type,
    file: new ReadableStream<Uint8Array>({
      start(out) {
        if (head.length > 0) out.enqueue(head);
        if (ended) out.close();
      },
      async pull(out) {
        const { value, done } = await reader.read();
        if (done) out.close();
        else out.enqueue(value);
      },
      cancel: (reason) => reader.cancel(reason),
    }),
  };
}

function concat(a: Uint8Array, b: Uint8Array) {
  const both = new Uint8Array(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
}

export class FileTooLarge extends Error {
  override readonly name = 'FileTooLarge';
}

/**
 * Counts and fingerprints a file while it passes through, so that a large one never has to fit in
 * the Worker's memory. The result is complete once the stream has been read to its end.
 */
export function measure(file: Bytes, maxBytes: number) {
  const hash = createHash('sha256');
  let size = 0;
  let tooLarge = false;
  const stream = file.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        size += chunk.byteLength;
        if (size > maxBytes) {
          tooLarge = true;
          throw new FileTooLarge();
        }
        hash.update(chunk);
        out.enqueue(chunk);
      },
    }),
  );
  return {
    stream,
    /** What passed through was too much, whatever error the reader of the stream reported. */
    exceeded: () => tooLarge,
    result: () => ({ size, sha256: hash.digest('hex') }),
  };
}
