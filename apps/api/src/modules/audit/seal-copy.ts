import type { Database } from '../../gateways/ports';

/** Where the copies of the audit seals live: storage that the database cannot reach. */
export interface SealStore {
  get(key: string): Promise<string | null>;
  put(key: string, body: string): Promise<void>;
}

export interface Seal {
  id: number;
  sealedAt: string;
  rows: number;
  prevHash: string;
  hash: string;
}

/** Numbers are padded, so that the objects list in the order of the chain. */
export const sealKey = (id: number) => `seals/${String(id).padStart(12, '0')}.json`;

export const r2SealStore = (bucket: R2Bucket): SealStore => ({
  get: async (key) => (await bucket.get(key))?.text() ?? null,
  put: async (key, body) => {
    await bucket.put(key, body);
  },
});

const hashOf = (copy: string) => (JSON.parse(copy) as Partial<Seal>).hash;

/**
 * Copies new seals out, and compares what is already there. A copy is never overwritten: one that
 * differs from the database means the log was rewritten, and management is told.
 */
export async function copySeals(db: Pick<Database, 'asService'>, store: SealStore) {
  const { newest, waiting } = await db.asService<{ newest: Seal | null; waiting: Seal[] }>(
    'seals_to_copy',
  );
  const differs = (seal: Seal) => db.asService('report_seal_mismatch', { p_seal: seal.id });
  if (newest) {
    const copy = await store.get(sealKey(newest.id));
    if (copy === null || hashOf(copy) !== newest.hash) await differs(newest);
  }
  for (const seal of waiting) {
    // Already there when an earlier run stopped between writing and noting it.
    const copy = await store.get(sealKey(seal.id));
    if (copy === null) await store.put(sealKey(seal.id), JSON.stringify(seal));
    else if (hashOf(copy) !== seal.hash) {
      await differs(seal);
      continue;
    }
    await db.asService('mark_seal_copied', { p_seal: seal.id });
  }
}
