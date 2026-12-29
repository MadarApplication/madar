import { type AuditPage, auditPage } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDatabase } from './harness';

type Page = AuditPage & { ok: boolean; code?: string };
let db: TestDatabase;
let boss: string;
let bossAccount: string;
beforeAll(async () => {
  db = await TestDatabase.create();
  boss = await db.staff('+201000000401', 'executive');
  const [row] = await db.admin<{ id: string }>(
    `select id from app.accounts where auth_user_id = $1`,
    [boss],
  );
  bossAccount = row!.id;
  await db.admin(`insert into app.audit_log (action, record_type, record_id, result, at, actor_account_id)
    select 'test.' || n, 'policy', n::text, case when n % 5 = 0 then 'refused' else 'ok' end,
      now() - make_interval(days => 250 - n), case when n % 2 = 0 then '${bossAccount}'::uuid end
    from generate_series(1, 250) n`);
});

const read = async (args: Record<string, unknown> = {}, sub = boss) => {
  const names = Object.keys(args);
  const [row] = await db.as<{ r: Page }>(
    { role: 'authenticated', sub, aal: 'aal2' },
    `select api.list_audit(${names.map((n, i) => `p_${n} => $${i + 1}`).join(', ')}) as r`,
    Object.values(args),
  );
  return row!.r;
};

describe('reading the audit log (BR-37)', () => {
  it('walks through every entry once, newest first, while new ones arrive', async () => {
    const seen: number[] = [];
    let before: number | null = null;
    do {
      const page: Page = await read({ before, limit: 60 });
      auditPage.parse(page);
      seen.push(...page.entries.map((e) => e.id));
      before = page.nextBefore;
      await db.admin(`select app.write_audit('test.later', 'policy', 'x')`);
    } while (before !== null);
    expect(seen).toHaveLength(250);
    expect(seen).toEqual([...new Set(seen)].sort((a, b) => b - a));
  });

  it('never gives more than 100 entries', async () => {
    expect((await read({ limit: 5000 })).entries).toHaveLength(100);
    expect((await read({ limit: -1 })).entries).toHaveLength(1);
  });

  it('filters by time, person, record and result', async () => {
    const week = new Date(Date.now() - 6.5 * 864e5).toISOString();
    const recent = (await read({ since: week })).entries.filter((e) => /\d/.test(e.action));
    expect(recent.map((e) => e.recordId)).toEqual([
      '250',
      '249',
      '248',
      '247',
      '246',
      '245',
      '244',
    ]);
    const [me] = await db.admin(`select id from app.staff where account_id = $1`, [bossAccount]);
    const mine = (await read({ staff: me!.id, limit: 100 })).entries;
    expect(mine.length).toBe(100);
    expect(mine.every((e) => e.actor?.id === bossAccount)).toBe(true);
    expect((await read({ result: 'refused' })).entries).toHaveLength(50);
    expect((await read({ record_type: 'policy', record_id: '7' })).entries).toHaveLength(1);
    expect((await read({ record_type: 'staff' })).entries).toEqual([]);
  });

  it('is refused without audit.read, and the refusal is recorded', async () => {
    const manager = await db.staff('+201000000402', 'sales_manager');
    expect(await read({}, manager)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect((await read({ limit: 1 })).entries[0]).toMatchObject({
      action: 'audit.list',
      result: 'refused',
      actor: { name: 'DEMO Staff', roles: ['sales_manager'] },
    });
  });

  it('T-22: names staff, but shows a customer by reference number only', async () => {
    const [customer] = await db.admin<{ id: string }>(
      `with c as (insert into app.contacts (phone_e164, name) values ('+201000000403', 'DEMO Customer') returning id)
       insert into app.accounts (contact_id, kind) select id, 'external' from c returning id`,
    );
    await db.admin(
      `select app.write_audit('login.code_verified', 'account', $1, p_actor => $1::text::uuid)`,
      [customer!.id],
    );
    const [entry] = (await read({ limit: 1 })).entries;
    expect(entry!.actor!.name).toMatch(/^ACC-/);
    expect(entry!.recordName).toMatch(/^ACC-/);
    expect(JSON.stringify(entry)).not.toContain('DEMO Customer');
  });
});
