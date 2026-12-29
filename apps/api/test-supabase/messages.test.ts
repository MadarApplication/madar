import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { db, newPhone } from './real';

/** Races that the embedded database, with its single connection, cannot show. */
const sql = (text: string) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_madar', 'psql', '-qAtU', 'postgres'], {
    input: `\\set ON_ERROR_STOP on\n${text}`,
    encoding: 'utf8',
  }).trim();

const PRICE = 1000;
const begin = (id: string) =>
  db.asService<{ send: boolean }>('begin_message_send', {
    p_message: id,
    p_costs: { whatsapp: PRICE, email: 0 },
  });
const add = (count: number) =>
  sql(`
    insert into app.message_types (code, audience, channels, valid_for, requested)
      values ('test_race', 'seeker', '{whatsapp}', '1 hour', true) on conflict do nothing;
    select app.queue_message('test_race', 'whatsapp', '${newPhone()}', 'operations')
      from generate_series(1, ${count});`).split('\n');

it('sends once when twenty workers ask at the same moment', async () => {
  const [id] = add(1);
  const answers = await Promise.all(Array.from({ length: 20 }, () => begin(id!)));
  expect(answers.filter((a) => a.send)).toHaveLength(1);
});

it('gives each message to one of several dispatchers', async () => {
  const ids = add(30);
  const claim = () => db.asService<{ messageId: string }[]>('claim_outbox', { p_limit: 10 });
  const claimed = (await Promise.all(Array.from({ length: 6 }, claim))).flat();
  const seen = claimed.map((row) => row.messageId).filter((id) => ids.includes(id));
  expect(new Set(seen).size).toBe(seen.length);
  expect(seen.length).toBeGreaterThan(0);
});

it('never spends more than the budget, even in parallel (BR-66)', async () => {
  // 300 EGP a day for this reserve, and 10 EGP for each of these messages.
  const answers = await Promise.all(add(40).map(begin));
  expect(answers.filter((a) => a.send).length).toBeLessThanOrEqual(30);
  const spent = sql(`select sum(cost_piastres) from app.messages where reserve = 'operations'`);
  expect(Number(spent)).toBe(30_000);
});
