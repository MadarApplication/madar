import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/lib/logger';

describe('log lines (T-22)', () => {
  it('hide phone numbers and keep ids whole, also an id with many digits', () => {
    const lines: string[] = [];
    const id = '6f2e3a02-4591-47d7-8d94-4539352098c0';
    createLogger((_level, line) => lines.push(line))('error', 'request', {
      requestId: id,
      error: new Error(`no reply for +201012345678 in ${id}, then 01012345678`),
    });
    expect(lines[0]).toContain(`"requestId":"${id}"`);
    expect(lines[0]).toContain(`for [number] in ${id}, then [number]`);
    expect(lines[0]).not.toContain('1012345678');
  });
});
