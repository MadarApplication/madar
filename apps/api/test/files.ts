import { createHash } from 'node:crypto';
import { eicar } from './fake-clamd.ts';
import { Buffer } from './buffer.ts';

/** Small files that are really what they claim to be. Everything is made in memory. */

type Piece = string | Uint8Array;
const join = (...pieces: Piece[]) =>
  Buffer.concat(pieces.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : p)));

/** One page whose content, or whose attached stream, is `content`. */
function buildPdf(content: Uint8Array, extraObject = '', trailer = ''): Buffer {
  const objects: Piece[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>'],
    [`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream'],
    ...(extraObject ? [[extraObject]] : []),
  ];
  let file = join('%PDF-1.4\n');
  const offsets = objects.map((object, i) => {
    const at = file.length;
    file = join(file, `${i + 1} 0 obj\n`, ...object, '\nendobj\n');
    return at;
  });
  const start = file.length;
  const rows = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  const size = objects.length + 1;
  return join(
    file,
    `xref\n0 ${size}\n0000000000 65535 f \n${rows}`,
    `trailer\n<< /Size ${size} /Root 1 0 R ${trailer}>>\nstartxref\n${start}\n%%EOF\n`,
  );
}

export const pdf = (text = 'DEMO') => buildPdf(join(`BT /F1 12 Tf 72 720 Td (${text}) Tj ET`));
/** A valid PDF, so that only the scanner can object to it. */
export const infectedPdf = () => buildPdf(join(eicar()));

/** Opens only with the password `demo` (standard security handler, revision 2). */
export function lockedPdf(): Buffer {
  const md5 = (...pieces: Piece[]) =>
    createHash('md5')
      .update(join(...pieces))
      .digest();
  const padding = Buffer.from(
    '28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A',
    'hex',
  );
  const pad = (password: string) => join(password, padding).subarray(0, 32);
  const id = md5('DEMO');
  const owner = rc4(md5(pad('owner')).subarray(0, 5), pad('demo'));
  const permissions = Buffer.from('fcffffff', 'hex');
  const key = md5(pad('demo'), owner, permissions, id).subarray(0, 5);
  const user = rc4(key, padding);
  const contentKey = md5(key, Buffer.from([4, 0, 0, 0, 0])).subarray(0, 10);
  const content = rc4(contentKey, join('BT /F1 12 Tf 72 720 Td (DEMO secret) Tj ET'));
  return buildPdf(
    content,
    `<< /Filter /Standard /V 1 /R 2 /O <${owner.toString('hex')}> /U <${user.toString('hex')}> /P -4 >>`,
    `/Encrypt 5 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>] `,
  );
}
function rc4(key: Uint8Array, data: Uint8Array): Buffer {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
  }
  let i = 0;
  let j = 0;
  return Buffer.from(
    data.map((byte) => {
      i = (i + 1) & 255;
      j = (j + s[i]!) & 255;
      [s[i], s[j]] = [s[j]!, s[i]!];
      return byte ^ s[(s[i]! + s[j]!) & 255]!;
    }),
  );
}

export const png = () =>
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
export const jpeg = () =>
  join(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0), 'DEMO', Uint8Array.of(0xff, 0xd9));
/** How every Word and Excel file starts. */
export const officeFile = () => join('PK\x03\x04', 'DEMO');
