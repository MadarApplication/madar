import { describe, expect, it } from 'vitest';
import { cleanJpeg } from '../src/lib/jpeg';
import { Buffer } from './buffer';
import { camera } from './files';

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

describe('public photos (BR-30)', () => {
  it('keep the picture and nothing the camera wrote', () => {
    const original = camera(640, 480);
    for (const secret of ['GPS-SECRET', 'COMMENT-SECRET', 'TRAILER-SECRET']) {
      expect(text(original)).toContain(secret);
    }
    const clean = cleanJpeg(original)!;
    expect(clean).toMatchObject({ width: 640, height: 480 });
    expect(text(clean.bytes)).not.toContain('SECRET');
    // The compressed data, with its stuffed byte and restart marker, is untouched.
    expect(text(clean.bytes)).toContain(text(new Uint8Array([0x12, 0xff, 0, 0x34, 0xff, 0xd0, 5])));
    expect(cleanJpeg(clean.bytes)!.bytes).toEqual(clean.bytes);
  });

  it('refuse what is not a whole JPEG', () => {
    const whole = camera(10, 10);
    for (const bad of [
      new Uint8Array(),
      Buffer.from('%PDF-1.7'),
      whole.subarray(0, 40),
      new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      new Uint8Array([0xff, 0xd8, 0x00, 0x11]),
    ]) {
      expect(cleanJpeg(bad)).toBeNull();
    }
  });
});
