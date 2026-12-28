import { expect, it } from 'vitest';
import { LogChannel, loginCodeText, smsParts } from '../src';

it('counts billed parts at the real boundaries', () => {
  expect([0, 70, 71, 134, 135].map((n) => smsParts('م'.repeat(n)))).toEqual([1, 1, 2, 2, 3]);
});

it('fits the login code in one part', () => {
  expect(smsParts(loginCodeText('123456'))).toBe(1);
});

it('writes the message in development', async () => {
  const lines: string[] = [];
  const channel = new LogChannel((line) => lines.push(line));
  const result = await channel.send({ to: '+201000000000', body: 'نص', idempotencyKey: 'k' });
  expect(result).toEqual({ status: 'accepted', providerId: 'k' });
  expect(lines).toEqual(['[sms → +201000000000] نص']);
});
