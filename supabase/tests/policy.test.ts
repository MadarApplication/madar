import { beforeAll, describe, expect, it } from 'vitest';
import { type Caller, TestDatabase } from './harness';

let db: TestDatabase;
let boss: Caller;
let sales: Caller;
let values: Record<string, unknown>;

beforeAll(async () => {
  db = await TestDatabase.create();
  boss = { role: 'authenticated', sub: await db.staff('+201000000001', 'executive'), aal: 'aal2' };
  sales = { role: 'authenticated', sub: await db.staff('+201000000002', 'sales'), aal: 'aal2' };
  values = (await db.admin<{ values: typeof values }>(`select values from app.policy_versions`))[0]!
    .values;
});

const issue = async (caller: Caller, next: object) =>
  (
    await db.as<{ r: { ok: boolean; code?: string; problem?: string } }>(
      caller,
      `select api.issue_policy_version($1, 'test reason') as r`,
      [JSON.stringify(next)],
    )
  )[0]!.r;

describe('policy versions', () => {
  it('starts with the rates in the specification', () => {
    expect(values).toMatchObject({
      sale_rate: '0.0125',
      rent_months: '0.25',
      broker_sale_rate: '0.0025',
      protection_months: 12,
      provisional_days: 7,
    });
    expect(values).not.toHaveProperty('vat_rate');
  });

  it('refuses a caller without the permission, and keeps the refusal in the audit log', async () => {
    expect(await issue(sales, values)).toEqual({ ok: false, code: 'FORBIDDEN' });
    const rows = await db.admin(
      `select result, detail, request_id, actor_roles from app.audit_log where action = 'policy.issue'`,
    );
    expect(rows).toEqual([
      {
        result: 'refused',
        detail: { code: 'FORBIDDEN' },
        request_id: 'test-request',
        actor_roles: ['sales'],
      },
    ]);
  });

  it('refuses an executive who has not used the second factor', async () => {
    expect(await issue({ ...boss, aal: 'aal1' } as Caller, values)).toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('AT-42: has no place for a settled rule', async () => {
    for (const key of [
      'entitlement_rule',
      'two_person_rule',
      'protection_start',
      'evidence_required',
    ]) {
      expect(await issue(boss, { ...values, [key]: false })).toMatchObject({
        code: 'INVALID_POLICY',
        problem: `unknown setting ${key}`,
      });
    }
  });

  it('rejects a percentage typed as a fraction, a missing value and a lone VAT rate', async () => {
    expect((await issue(boss, { ...values, sale_rate: '1.25' })).ok).toBe(false);
    expect((await issue(boss, { ...values, sale_rate: null })).ok).toBe(false);
    expect((await issue(boss, { ...values, vat_rate: '0.14' })).ok).toBe(false);
    expect((await issue(boss, { ...values, provisional_days: 0 })).ok).toBe(false);
  });

  it('adds a version and never changes an old one', async () => {
    expect(await issue(boss, { ...values, sale_rate: '0.015' })).toEqual({
      ok: true,
      versionNo: 2,
    });
    const [now] = await db.as<{ p: { versionNo: number; values: { sale_rate: string } } }>(
      sales,
      `select api.current_policy() as p`,
    );
    expect(now!.p.versionNo).toBe(2);
    expect(now!.p.values.sale_rate).toBe('0.015');
    expect(now!.p.values).not.toHaveProperty('sms_cap_staff_piastres');
    await expect(db.admin(`update app.policy_versions set reason = 'edited'`)).rejects.toThrow(
      /insert-only/,
    );
  });

  it('D-18: takes the term of an owner’s consent through the command, whole months only', async () => {
    expect((await issue(boss, { ...values, consent_months: 0 })).ok).toBe(false);
    expect((await issue(boss, { ...values, consent_months: 1.5 })).ok).toBe(false);
    expect(await issue(boss, { ...values, consent_months: 6 })).toMatchObject({ ok: true });
    const [row] = await db.admin<{ months: number }>(
      `select ((app.current_policy()).values ->> 'consent_months')::int as months`,
    );
    expect(row!.months).toBe(6);
  });
});
