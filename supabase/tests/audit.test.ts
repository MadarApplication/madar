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

const server = (fn: string) =>
  db.as({ role: 'service_role' }, `select api.${fn}() as r`, []).then(([row]) => row!);

const alerts = (topic: string) =>
  db.admin<{ payload: Record<string, unknown> }>(
    `select payload from app.outbox where topic = $1 order by id`,
    [topic],
  );

describe('sealing on a schedule (ADR-010)', () => {
  it('seals what is new, and checks the whole chain once a day', async () => {
    await server('audit_upkeep');
    await db.admin(`select app.write_audit('test.more', 'policy', 'y')`);
    await server('audit_upkeep');
    const [left] = await db.admin<{ n: number }>(
      `select count(*)::int as n from app.audit_log a
       where not exists (select 1 from app.audit_seal_items i where i.audit_id = a.id)`,
    );
    expect(left!.n).toBe(0);
    const checks = await db.admin(`select broken_seal from app.audit_checks`);
    expect(checks).toEqual([{ broken_seal: null }]);
    expect(await alerts('alert.audit_broken')).toEqual([]);
  });

  it('tells management when a sealed row was changed', async () => {
    // Only someone who can switch the protection off can do this.
    await db.admin(`alter table app.audit_log disable trigger user`);
    await db.admin(`update app.audit_log set record_id = 'changed' where action = 'test.7'`);
    await db.admin(`alter table app.audit_log enable trigger user`);
    await db.admin(`alter table app.audit_checks disable trigger user`);
    await db.admin(`update app.audit_checks set checked_at = now() - interval '2 days'`);
    await db.admin(`alter table app.audit_checks enable trigger user`);
    await server('audit_upkeep');
    expect(await alerts('alert.audit_broken')).toHaveLength(1);
    const [notice] = await db.admin<{ n: number }>(
      `select count(*)::int as n from app.notifications where kind = 'alert.audit_broken'`,
    );
    expect(notice!.n).toBeGreaterThan(0);
  });
});

describe('unusual reading (T-19)', () => {
  const opened = (account: string, count: number, action = 'lead.read') =>
    db.admin(
      `insert into app.audit_log (action, record_type, record_id, result, actor_account_id, detail)
       select $2, 'lead', case when $2 = 'lead.list' then null else n::text end, 'ok', $1,
         case when $2 = 'lead.list' then jsonb_build_object('page', n) else '{}' end
       from generate_series(1, $3) n`,
      [account, action, count],
    );
  const accountOf = async (phone: string) => {
    const sub = await db.staff(phone, 'coordinator');
    const [row] = await db.admin<{ id: string }>(
      `select id from app.accounts where auth_user_id = $1`,
      [sub],
    );
    return row!.id;
  };

  it('tells once a day about whoever opens too many records or list pages', async () => {
    const [reader, pager, ordinary] = [
      await accountOf('+201000000404'),
      await accountOf('+201000000405'),
      await accountOf('+201000000406'),
    ];
    await opened(reader, 60);
    await opened(pager, 30, 'lead.list');
    await opened(ordinary, 59);
    // The same record again, and the same page again, are not more.
    await opened(ordinary, 59);
    await server('watch_reads');
    await server('watch_reads');
    expect((await alerts('alert.unusual_reads')).map((a) => a.payload)).toEqual(
      expect.arrayContaining([
        { who: 'DEMO Staff', records: 60, pages: 0 },
        { who: 'DEMO Staff', records: 0, pages: 30 },
      ]),
    );
    expect(await alerts('alert.unusual_reads')).toHaveLength(2);
  });
});

describe('the copy of the seals outside (D-120)', () => {
  type State = { newest: { id: number } | null; waiting: { id: number; hash: string }[] };
  const state = async () => {
    const [row] = await db.as<{ r: State }>(
      { role: 'service_role' },
      `select api.seals_to_copy() as r`,
      [],
    );
    return row!.r;
  };

  it('gives what waits, oldest first, and remembers what was copied', async () => {
    const before = await state();
    expect(before.newest).toBeNull();
    expect(before.waiting.length).toBeGreaterThan(0);
    const first = before.waiting[0]!.id;
    for (let i = 0; i < 2; i++)
      await db.as({ role: 'service_role' }, `select api.mark_seal_copied($1)`, [first]);
    const after = await state();
    expect(after.newest?.id).toBe(first);
    expect(after.waiting.map((s) => s.id)).not.toContain(first);
  });

  it('is for the server only', async () => {
    await expect(
      db.as({ role: 'authenticated', sub: boss, aal: 'aal2' }, `select api.seals_to_copy()`, []),
    ).rejects.toThrow(/permission denied/);
  });
});
