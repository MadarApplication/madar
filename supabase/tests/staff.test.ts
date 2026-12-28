import { beforeEach, describe, expect, it } from 'vitest';
import { type Row, TestDatabase } from './harness';

interface Result {
  ok: boolean;
  code?: string;
  id?: string;
  closedLogin?: string | null;
}

let db: TestDatabase;
let boss: string;
let areas: { id: string; code: string }[];
beforeEach(async () => {
  db = await TestDatabase.create();
  boss = await db.staff('+201000000001', 'executive');
  areas = await db.admin(`select id, code from app.areas order by code`);
});

const run = async (sub: string, fn: string, ...args: unknown[]) => {
  const list = args.map((_, i) => `$${i + 1}`).join(', ');
  const values = args.map((a) => (Array.isArray(a) ? JSON.stringify(a) : a));
  const caller = { role: 'authenticated', sub, aal: 'aal2' } as const;
  return (await db.as<{ r: Result }>(caller, `select api.${fn}(${list}) as r`, values))[0]!.r;
};
const create = (phone: string, roles = ['coordinator'], areaIds: string[] = [], sub = boss) =>
  run(sub, 'create_staff', phone, 'DEMO Person', roles, areaIds);
const staffIdOf = async (sub: string) =>
  (
    await db.admin<{ id: string }>(
      `select s.id from app.staff s join app.accounts a on a.id = s.account_id where a.auth_user_id = $1`,
      [sub],
    )
  )[0]!.id;
const lastAudit = async () =>
  (await db.admin<Row>(`select * from app.audit_log order by id desc limit 1`))[0]!;

describe('adding staff (BR-62)', () => {
  it('creates a staff login with roles and areas, and records who did it', async () => {
    const { id } = await create('+201000000010', ['sales'], [areas[0]!.id]);
    const [row] = await db.admin(
      `select a.kind, sr.role, sr.granted_by, ar.code from app.staff s
       join app.accounts a on a.id = s.account_id join app.staff_roles sr on sr.staff_id = s.id
       join app.staff_areas sa on sa.staff_id = s.id join app.areas ar on ar.id = sa.area_id
       where s.id = $1`,
      [id],
    );
    expect(row).toEqual({
      kind: 'staff',
      role: 'sales',
      granted_by: await staffIdOf(boss),
      code: areas[0]!.code,
    });
    const audit = await lastAudit();
    expect(audit).toMatchObject({ action: 'staff.create', record_id: id, result: 'ok' });
    // The audit log can never be erased, so it must hold no personal data.
    expect(JSON.stringify(audit)).not.toMatch(/DEMO Person|201000000010/);
  });

  it('D-11: refuses a number that belongs to a customer, an owner or another employee', async () => {
    await db.admin(
      `with c as (insert into app.contacts (phone_e164) values ('+201000000011') returning id)
       insert into app.accounts (contact_id, kind) select id, 'external' from c`,
    );
    await db.admin(`insert into app.contacts (phone_e164) values ('+201000000012')`);
    for (const phone of ['+201000000011', '+201000000012', '+201000000001']) {
      expect((await create(phone)).code).toBe('PHONE_IN_USE');
    }
    expect(await db.admin(`select 1 from app.staff`)).toHaveLength(1);
  });

  it('BR-72: needs an area for the roles that work per area', async () => {
    for (const role of ['sales', 'data_collector']) {
      expect((await create('+201000000013', [role])).code).toBe('AREA_REQUIRED');
    }
    expect((await create('+201000000013', ['finance'])).ok).toBe(true);
  });

  it('refuses unknown roles, unknown or closed areas, bad phones and empty names', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    await db.admin(`update app.areas set active = false where id = $1`, [areas[1]!.id]);
    const attempts = [
      create('+201000000014', ['seeker']),
      create('+201000000014', []),
      create('+201000000014', ['sales'], [unknown]),
      create('+201000000014', ['sales'], [areas[1]!.id]),
      create('01000000014'),
      run(boss, 'create_staff', '+201000000014', '  ', ['finance'], []),
    ];
    for (const attempt of attempts) expect((await attempt).code).toBe('INVALID_STAFF');
  });
});

describe('changing staff', () => {
  const update = (id: string, version: number, roles: string[], areaIds: string[] = []) =>
    run(boss, 'update_staff', id, version, 'DEMO Renamed', roles, areaIds);

  it('changes only what differs, and says what changed', async () => {
    const id = (await create('+201000000020', ['sales', 'coordinator'], [areas[0]!.id])).id!;
    await db.admin(
      `update app.staff_roles set granted_at = '2026-01-01' where role = 'coordinator'`,
    );
    expect((await update(id, 1, ['coordinator', 'finance'], [areas[1]!.id])).ok).toBe(true);
    expect((await lastAudit()).detail).toEqual({
      rolesAdded: ['finance'],
      rolesRemoved: ['sales'],
      areasAdded: [areas[1]!.code],
      areasRemoved: [areas[0]!.code],
      renamed: true,
    });
    const [kept] = await db.admin(
      `select granted_at::date::text as day from app.staff_roles where staff_id = $1 and role = 'coordinator'`,
      [id],
    );
    expect(kept!.day).toBe('2026-01-01');
  });

  it('refuses an edit based on old data', async () => {
    const id = (await create('+201000000021')).id!;
    expect((await update(id, 1, ['finance'])).ok).toBe(true);
    expect((await update(id, 1, ['executive'])).code).toBe('STALE_VERSION');
  });

  it('takes effect on the very next request', async () => {
    const id = (await create('+201000000022', ['executive'])).id!;
    const [login] = await db.admin<{ sub: string }>(
      `update app.accounts set auth_user_id = gen_random_uuid()
       where id = (select account_id from app.staff where id = $1) returning auth_user_id as sub`,
      [id],
    );
    expect((await run(login!.sub, 'list_staff')).ok).toBe(true);
    await update(id, 1, ['finance']);
    expect((await run(login!.sub, 'list_staff')).code).toBe('FORBIDDEN');
  });

  it('lets people keep an area that was switched off later', async () => {
    const id = (await create('+201000000023', ['sales'], [areas[0]!.id])).id!;
    await db.admin(`update app.areas set active = false where id = $1`, [areas[0]!.id]);
    expect((await update(id, 1, ['sales'], [areas[0]!.id])).ok).toBe(true);
  });
});

describe('ending access', () => {
  it('closes the account and its login at once, and keeps the roles on record', async () => {
    const sales = await db.staff('+201000000030', 'sales');
    const id = await staffIdOf(sales);
    expect(await run(boss, 'deactivate_staff', id)).toEqual({ ok: true, id, closedLogin: sales });
    const caller = { role: 'authenticated', sub: sales, aal: 'aal2' } as const;
    const [seen] = await db.as(caller, `select api.me() as me, api.current_policy() as policy`);
    expect(seen).toEqual({ me: null, policy: null });
    // A login that was half-way through cannot attach itself to the closed account.
    const [late] = await db.as<{ r: Result }>(
      { role: 'service_role' },
      `select api.link_auth_user($1, $2, gen_random_uuid()) as r`,
      await db
        .admin<{ id: string; login_key: string }>(
          `select a.id, a.login_key from app.accounts a join app.staff s on s.account_id = a.id where s.id = $1`,
          [id],
        )
        .then(([a]) => [a!.id, a!.login_key]),
    );
    expect(late!.r.ok).toBe(false);
    expect(await db.admin(`select 1 from app.staff_roles where staff_id = $1`, [id])).toHaveLength(
      1,
    );
    expect((await run(boss, 'deactivate_staff', id)).code).toBe('STAFF_INACTIVE');
    expect((await run(boss, 'update_staff', id, 2, 'DEMO', ['finance'], [])).code).toBe(
      'STAFF_INACTIVE',
    );
  });

  // Requests and deals do not exist yet. This proves the gate they will use, not AT-62 itself.
  it('BR-62: refuses while the person has open work', async () => {
    const id = (await create('+201000000031')).id!;
    await db.admin(
      `create or replace function app.staff_open_work(p_staff uuid) returns int
       language sql stable set search_path = '' as $$ select 2 $$`,
    );
    expect((await run(boss, 'deactivate_staff', id)).code).toBe('STAFF_HAS_OPEN_WORK');
    const [row] = await db.admin(`select active from app.staff where id = $1`, [id]);
    expect(row!.active).toBe(true);
  });

  it('resets an authenticator by leaving the old login behind', async () => {
    const other = await db.staff('+201000000032', 'finance');
    const id = await staffIdOf(other);
    const key = async () =>
      (
        await db.admin<{ login_key: string }>(
          `select a.login_key from app.accounts a join app.staff s on s.account_id = a.id where s.id = $1`,
          [id],
        )
      )[0]!.login_key;
    const before = await key();
    expect(await run(boss, 'reset_staff_authenticator', id)).toMatchObject({ closedLogin: other });
    expect(await key()).not.toBe(before);
    const caller = { role: 'authenticated', sub: other, aal: 'aal2' } as const;
    expect((await db.as(caller, `select api.me() as me`))[0]!.me).toBeNull();
    const [row] = await db.admin(`select active from app.staff where id = $1`, [id]);
    expect(row!.active).toBe(true);
  });
});

describe('returning, and changing number (D-27)', () => {
  const phoneOf = async (id: string) =>
    (
      await db.admin<{ phone: string }>(
        `select c.phone_e164 as phone from app.staff s join app.accounts a on a.id = s.account_id
         join app.contacts c on c.id = a.contact_id where s.id = $1`,
        [id],
      )
    )[0]!.phone;

  it('changes a number only to a free one, and closes the old login', async () => {
    const sub = await db.staff('+201000000040', 'finance');
    const id = await staffIdOf(sub);
    await db.admin(`insert into app.contacts (phone_e164) values ('+201000000041')`);
    const change = (version: number, phone: string) =>
      run(boss, 'change_staff_phone', id, version, phone);
    // A customer's number, the boss's own, and the one they already have.
    for (const taken of ['+201000000041', '+201000000001', '+201000000040']) {
      expect((await change(1, taken)).code).toBe('PHONE_IN_USE');
    }
    expect((await change(1, '01000000042')).code).toBe('INVALID_STAFF');
    expect((await change(7, '+201000000042')).code).toBe('STALE_VERSION');
    expect(await phoneOf(id)).toBe('+201000000040');

    expect(await change(1, '+201000000042')).toEqual({ ok: true, id, closedLogin: sub });
    expect(await phoneOf(id)).toBe('+201000000042');
    const audit = await lastAudit();
    expect(audit).toMatchObject({ action: 'staff.change_phone', record_id: id, result: 'ok' });
    expect(JSON.stringify(audit)).not.toContain('20100000004');
  });

  it('reopens a closed account only, with roles and areas given again', async () => {
    const id = (await create('+201000000043', ['executive'])).id!;
    const reopen = (version: number, phone: string, roles = ['sales'], ids = [areas[0]!.id]) =>
      run(boss, 'reopen_staff', id, version, phone, 'DEMO Back', roles, ids);
    expect((await reopen(1, '+201000000043')).code).toBe('STAFF_ACTIVE');
    await run(boss, 'deactivate_staff', id);
    const [{ version } = { version: 0 }] = await db.admin<{ version: number }>(
      `select version from app.staff where id = $1`,
      [id],
    );
    expect((await reopen(version + 1, '+201000000043')).code).toBe('STALE_VERSION');
    expect((await reopen(version, '+201000000001')).code).toBe('PHONE_IN_USE');
    expect((await reopen(version, '+201000000043', ['sales'], [])).code).toBe('AREA_REQUIRED');
    // Nothing is half done after a refusal.
    const [closed] = await db.admin(`select active from app.staff where id = $1`, [id]);
    expect(closed!.active).toBe(false);

    expect((await reopen(version, '+201000000043')).ok).toBe(true);
    const [row] = await db.admin(
      `select s.active, s.deactivated_at, a.status, a.auth_user_id, array_agg(sr.role) as roles
       from app.staff s join app.accounts a on a.id = s.account_id
       join app.staff_roles sr on sr.staff_id = s.id where s.id = $1 group by s.id, a.id`,
      [id],
    );
    expect(row).toEqual({
      active: true,
      deactivated_at: null,
      status: 'active',
      auth_user_id: null,
      roles: ['sales'],
    });
    expect((await lastAudit()).detail).toMatchObject({
      rolesAdded: ['sales'],
      rolesRemoved: ['executive'],
    });
  });
});

describe('who may manage staff', () => {
  it('nobody changes their own account, so one executive always remains', async () => {
    const own = await staffIdOf(boss);
    for (const [fn, ...rest] of [
      ['update_staff', 1, 'DEMO', ['executive', 'finance'], []],
      ['deactivate_staff'],
      ['reset_staff_authenticator'],
      ['change_staff_phone', 1, '+201000000049'],
      ['reopen_staff', 1, '+201000000049', 'DEMO', ['executive'], []],
    ] as [string, ...unknown[]][]) {
      expect((await run(boss, fn, own, ...rest)).code).toBe('SELF_CHANGE');
    }
    expect(await lastAudit()).toMatchObject({ result: 'refused', detail: { code: 'SELF_CHANGE' } });
  });

  it('needs the second factor', async () => {
    const caller = { role: 'authenticated', sub: boss, aal: 'aal1' } as const;
    const [row] = await db.as<{ r: Result }>(caller, `select api.list_staff() as r`);
    expect(row!.r.code).toBe('FORBIDDEN');
  });
});

describe('property types', () => {
  it('are readable by visitors, without the switched-off ones', async () => {
    await db.admin(`update app.property_types set active = false where code = 'showroom'`);
    const rows = await db.as<{ code: string }>(
      { role: 'anon' },
      `select code from api.property_types order by position`,
    );
    expect(rows.map((r) => r.code)).toEqual([
      'factory',
      'warehouse',
      'industrial-land',
      'shop',
      'mall-unit',
    ]);
  });
});
