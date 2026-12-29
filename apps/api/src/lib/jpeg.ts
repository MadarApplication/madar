/**
 * Keeps of a JPEG only what draws the picture. Cameras and editors write the place, the time and
 * the device into the other parts, and a public photo must not tell any of them (BR-30).
 */
const KEPT = new Set([
  0xdb, // quantisation tables
  0xc0, // baseline frame
  0xc1, // extended frame
  0xc2, // progressive frame
  0xc4, // Huffman tables
  0xdd, // restart interval
  0xda, // scan
]);
const FRAMES = new Set([0xc0, 0xc1, 0xc2]);
const END = 0xd9;

export interface CleanJpeg {
  bytes: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

/** Null when it is not a whole JPEG of the plain kind that a browser writes. */
export function cleanJpeg(file: Uint8Array): CleanJpeg | null {
  if (file[0] !== 0xff || file[1] !== 0xd8) return null;
  const parts = [file.subarray(0, 2)];
  let size: { width: number; height: number } | null = null;
  let scanned = false;
  let at = 2;
  while (at + 1 < file.length) {
    if (file[at] !== 0xff) return null;
    const marker = file[at + 1]!;
    // Fill bytes before a marker.
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === END) {
      if (!size || !scanned) return null;
      parts.push(file.subarray(at, at + 2));
      // Whatever follows the end, such as a second picture with its own data, is left behind.
      return { bytes: join(parts), ...size };
    }
    const length = (file[at + 2]! << 8) | file[at + 3]!;
    const end = at + 2 + length;
    if (length < 2 || end > file.length) return null;
    if (FRAMES.has(marker)) {
      const height = (file[at + 5]! << 8) | file[at + 6]!;
      const width = (file[at + 7]! << 8) | file[at + 8]!;
      if (length < 8 || !width || !height) return null;
      size = { width, height };
    }
    let next = end;
    if (marker === 0xda) {
      scanned = true;
      // The compressed picture runs until a marker. FF 00 is a byte of data and FF D0–D7 restart.
      while (next + 1 < file.length && !isMarker(file, next)) next++;
    }
    if (KEPT.has(marker)) parts.push(file.subarray(at, next));
    at = next;
  }
  return null;
}

const isMarker = (file: Uint8Array, i: number) => {
  const next = file[i + 1]!;
  return file[i] === 0xff && next !== 0x00 && !(next >= 0xd0 && next <= 0xd7);
};

function join(parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
