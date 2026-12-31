import { PERMISSIONS, ROLE_PERMISSIONS } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestDatabase } from './harness';

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.create();
});

describe('exposed surface', () => {
  it('protects every table with forced row level security', async () => {
    const open = await db.admin(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'app' and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity)`,
    );
    expect(open).toEqual([]);
  });

  it('lets each role execute only the functions listed here', async () => {
    const rows = await db.admin<{ role: string; name: string }>(
      `select r.role, n.nspname || '.' || p.proname as name
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       cross join unnest(array['anon', 'authenticated']) r(role)
       where n.nspname in ('app', 'api', 'authz') and has_function_privilege(r.role, p.oid, 'execute')
       order by 1, 2`,
    );
    const of = (role: string) => rows.filter((r) => r.role === role).map((r) => r.name);
    expect(of('anon')).toEqual([
      'api.content',
      'api.listing_disclosure',
      'api.public_counts',
      'api.public_listing',
      'api.public_listings',
      'api.public_media',
      'api.public_terms',
    ]);
    expect(of('authenticated').sort()).toEqual(
      [
        'api.add_scope',
        'api.begin_document_upload',
        'api.begin_listing_photo',
        'api.begin_second_factor',
        'api.change_staff_phone',
        'api.complete_second_factor',
        'api.confirm_listing',
        'api.assign_lead',
        'api.cancel_viewing',
        'api.change_viewing',
        'api.lead_viewings',
        'api.list_viewings',
        'api.record_attendance',
        'api.schedule_viewing',
        'api.approve_line',
        'api.add_deal_cost',
        'api.deal_economics',
        'api.incentive_data',
        'api.reverse_deal_cost',
        'api.sales_report',
        'api.set_ad_spend',
        'api.decide_money_back',
        'api.list_commissions',
        'api.record_receipt',
        'api.request_reversal',
        'api.settle_line',
        'api.close_lead',
        'api.complete_acknowledgment',
        'api.create_lead',
        'api.decide_prior_knowledge',
        'api.create_deal',
        'api.end_deal',
        'api.lead_deals',
        'api.list_deals',
        'api.move_deal_to_documentation',
        'api.read_deal',
        'api.record_agreement',
        'api.add_contract_version',
        'api.confirm_completion',
        'api.end_lease_early',
        'api.record_payment_proof',
        'api.hand_over_work',
        'api.lead_assignees',
        'api.list_leads',
        'api.listing_disclosure',
        'api.public_terms',
        'api.log_lead_activity',
        'api.qualify_lead',
        'api.read_lead',
        'api.send_acknowledgment',
        'api.add_thread',
        'api.send_owner_consent',
        'api.record_owner_answer',
        'api.record_paper_agreement',
        'api.end_agreement',
        'api.send_representation',
        'api.accept_broker_terms',
        'api.withdraw_broker_terms',
        'api.record_owner_check',
        'api.property_consent',
        'api.decide_prospect',
        'api.draft_from_prospect',
        'api.list_prospects',
        'api.content',
        'api.create_listing',
        'api.create_property',
        'api.create_staff',
        'api.current_policy',
        'api.deactivate_staff',
        'api.decide_source_change',
        'api.get_document',
        'api.get_property',
        'api.issue_policy_version',
        'api.list_audit',
        'api.list_notifications',
        'api.list_properties',
        'api.list_staff',
        'api.listing_media_readable',
        'api.me',
        'api.open_document',
        'api.pause_listing',
        'api.property_listings',
        'api.public_counts',
        'api.public_listing',
        'api.public_listings',
        'api.public_media',
        'api.publish_listing',
        'api.read_notifications',
        'api.remove_listing_photo',
        'api.remove_scope',
        'api.reopen_property',
        'api.reopen_staff',
        'api.request_source_change',
        'api.reset_staff_authenticator',
        'api.review_property',
        'api.set_listing_price',
        'api.set_property_parts',
        'api.set_scope_price',
        'api.submit_property',
        'api.update_property',
        'api.update_staff',
        'authz.actor_id',
        'authz.has_permission',
        'authz.in_area',
        'authz.is_aal2',
        'authz.permission_scope',
        'authz.staff_id',
      ].sort(),
    );
  });

  it('pins the search path of every privileged function', async () => {
    const loose = await db.admin(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('app', 'api', 'authz') and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))`,
    );
    expect(loose).toEqual([]);
  });

  // The tests run on a newer PostgreSQL than Supabase does. There, a deferred trigger runs at commit
  // with the rights of whoever is signed in, who may not touch `app` at all.
  it('gives every deferred trigger the rights of its owner', async () => {
    const loose = await db.admin(
      `select t.tgname from pg_trigger t join pg_proc p on p.oid = t.tgfoid
       where t.tginitdeferred and not p.prosecdef`,
    );
    expect(loose).toEqual([]);
  });

  it('refuses direct writes to tables by signed-in users', async () => {
    const sub = await db.staff('+201000000001', 'executive');
    const caller = { role: 'authenticated', sub, aal: 'aal2' } as const;
    await expect(db.as(caller, `delete from app.audit_log`)).rejects.toThrow(/permission denied/);
    await expect(db.as(caller, `update app.areas set active = false`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.as(caller, `select * from app.contacts`)).rejects.toThrow(/permission denied/);
  });
});

describe('permissions', () => {
  it('match the shared contract exactly', async () => {
    const rows = await db.admin<{ role: string; permission: string; scope: string }>(
      `select role, permission, scope from app.role_permissions`,
    );
    const fromDatabase = rows.map((r) => `${r.role} ${r.permission} ${r.scope}`).sort();
    const fromContract = Object.entries(ROLE_PERMISSIONS)
      .flatMap(([role, grants]) => Object.entries(grants).map(([p, s]) => `${role} ${p} ${s}`))
      .sort();
    expect(fromDatabase).toEqual(fromContract);
    const known: readonly string[] = PERMISSIONS;
    expect(rows.filter((r) => !known.includes(r.permission))).toEqual([]);
  });

  it('AT-68: gives a staff session without the second factor no permission at all', async () => {
    const sub = await db.staff('+201000000002', 'executive');
    const me = async (aal: 'aal1' | 'aal2') =>
      (
        await db.as<{ me: { permissions: object } }>(
          { role: 'authenticated', sub, aal },
          `select api.me() as me`,
        )
      )[0]!.me;
    expect((await me('aal1')).permissions).toEqual({});
    expect((await me('aal2')).permissions).toEqual(ROLE_PERMISSIONS.executive);
  });

  it('AT-72: gives a data collector nothing on requests, deals or commissions', () => {
    const allowed = Object.keys(ROLE_PERMISSIONS.data_collector).sort();
    expect(allowed).toEqual(['consent.request', 'property.create', 'property.update']);
  });

  it('removes access at once when a staff member is deactivated', async () => {
    const sub = await db.staff('+201000000003', 'executive');
    const caller = { role: 'authenticated', sub, aal: 'aal2' } as const;
    await db.admin(
      `update app.staff set active = false, deactivated_at = now()
       where account_id = (select id from app.accounts where auth_user_id = $1)`,
      [sub],
    );
    expect((await db.as(caller, `select api.me() as me`))[0]!.me).toBeNull();
    expect((await db.as(caller, `select authz.has_permission('audit.read') as ok`))[0]!.ok).toBe(
      false,
    );
  });

  it('AT-02: makes a customer role on a staff account impossible', async () => {
    await db.staff('+201000000004', 'sales');
    await expect(
      db.admin(
        `insert into app.account_roles (account_id, role)
         select a.id, 'owner' from app.accounts a join app.contacts c on c.id = a.contact_id
         where c.phone_e164 = '+201000000004'`,
      ),
    ).rejects.toThrow(/foreign key/);
  });
});

describe('audit log (BR-37)', () => {
  it('AT-37: cannot be edited or emptied, even by the table owner', async () => {
    await db.admin(`select app.write_audit('test.action', 'test', '1')`);
    for (const sql of [
      `update app.audit_log set action = 'x'`,
      `delete from app.audit_log`,
      `truncate app.audit_log cascade`,
    ]) {
      await expect(db.admin(sql)).rejects.toThrow(/insert-only/);
    }
  });

  it('is readable only with audit.read', async () => {
    const sales = await db.staff('+201000000005', 'sales');
    const boss = await db.staff('+201000000006', 'executive');
    const count = async (sub: string) =>
      (await db.as({ role: 'authenticated', sub, aal: 'aal2' }, `select 1 from api.audit_log`))
        .length;
    expect(await count(sales)).toBe(0);
    expect(await count(boss)).toBeGreaterThan(0);
  });

  it('detects a row changed behind the application', async () => {
    const seal = () => db.as({ role: 'service_role' }, `select api.seal_audit_log()`);
    const broken = async () =>
      (await db.as({ role: 'service_role' }, `select api.verify_audit_log() as id`))[0]!.id;
    await seal();
    await db.admin(`select app.write_audit('test.second', 'test', '2')`);
    await seal();
    expect(await broken()).toBeNull();

    await db.admin(`alter table app.audit_log disable trigger all`);
    await db.admin(`update app.audit_log set action = 'forged' where action = 'test.second'`);
    expect(await broken()).not.toBeNull();
    await db.admin(`update app.audit_log set action = 'test.second' where action = 'forged'`);
    await db.admin(`alter table app.audit_log enable trigger all`);
    expect(await broken()).toBeNull();
  });
});

describe('reference numbers', () => {
  it('count per prefix without gaps', async () => {
    const [row] = await db.admin<{ a: string; b: string }>(
      `select app.next_ref('TESTA') as a, app.next_ref('TESTA') as b`,
    );
    expect(row!.a).toMatch(/^TESTA-\d{4}-000001$/);
    expect(row!.b).toMatch(/^TESTA-\d{4}-000002$/);
  });
});
