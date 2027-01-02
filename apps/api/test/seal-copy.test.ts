import { describe, expect, it } from 'vitest';
import { copySeals, type Seal, sealKey } from '../src/modules/audit/seal-copy';

const seal = (id: number, hash = `h${id}`): Seal => ({
  id,
  sealedAt: '2027-01-02T00:00:00Z',
  rows: 1,
  prevHash: `h${id - 1}`,
  hash,
});

function world(newest: Seal | null, waiting: Seal[], copies: Seal[] = []) {
  const objects = new Map(copies.map((c) => [sealKey(c.id), JSON.stringify(c)]));
  const calls: string[] = [];
  const db = {
    asService: <T>(fn: string, args?: Record<string, unknown>) => {
      if (fn === 'seals_to_copy') return Promise.resolve({ newest, waiting } as T);
      calls.push(`${fn} ${String(args?.p_seal)}`);
      return Promise.resolve(null as T);
    },
  };
  const store = {
    get: (key: string) => Promise.resolve(objects.get(key) ?? null),
    put: (key: string, body: string) => {
      // The bucket is locked: writing over an object fails.
      if (objects.has(key)) return Promise.reject(new Error('locked'));
      objects.set(key, body);
      return Promise.resolve();
    },
  };
  return { run: () => copySeals(db, store), objects, calls };
}

describe('copying the audit seals out (D-120)', () => {
  it('writes each new seal once and notes it, also after a run that stopped halfway', async () => {
    const w = world(null, [seal(1), seal(2)], [seal(1)]);
    await w.run();
    expect([...w.objects.keys()]).toEqual(['seals/000000000001.json', 'seals/000000000002.json']);
    expect(w.calls).toEqual(['mark_seal_copied 1', 'mark_seal_copied 2']);
  });

  it('tells management when the newest copy differs or is gone', async () => {
    const changed = world(seal(2, 'rewritten'), [], [seal(2)]);
    await changed.run();
    const gone = world(seal(3), []);
    await gone.run();
    expect([...changed.calls, ...gone.calls]).toEqual([
      'report_seal_mismatch 2',
      'report_seal_mismatch 3',
    ]);
  });

  it('never writes over a copy that says otherwise', async () => {
    const w = world(null, [seal(1, 'rewritten')], [seal(1)]);
    await w.run();
    expect(w.calls).toEqual(['report_seal_mismatch 1']);
    expect(w.objects.get(sealKey(1))).toContain('"hash":"h1"');
  });
});
