import { MEASURES, PROPERTY_SOURCES, SPEC_CODES } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { type Caller, TestDatabase } from './harness';

interface Result {
  ok: boolean;
  code?: string;
  id: string;
  [key: string]: unknown;
}
interface Seen extends Result {
  version: number;
  state: string;
  round: number;
  components: { id: string; name: string; areaM2: number }[];
  scopes: {
    id: string;
    whole: boolean;
    operation: string;
    price: string;
    componentIds: string[];
  }[];
  can: Record<string, unknown>;
  sold?: boolean;
  owner: { name: string; phone: string } | null;
}
const SERVER: Caller = { role: 'service_role' };
const as = (sub: string): Caller => ({ role: 'authenticated', sub, aal: 'aal2' });

let db: TestDatabase;
let area: Record<string, string>;
/** Amr collects in 10th of Ramadan, Mona sells there, Dina reviews first, Noha and Ramy second. */
let amr: Caller, mona: Caller, dina: Caller, noha: Caller, ramy: Caller, boss: Caller, far: Caller;
let subs: Record<string, string>;
let phones = 100;

beforeAll(async () => {
  db = await TestDatabase.create();
  const rows = await db.admin<{ code: string; id: string }>(`select code, id from app.areas`);
  area = Object.fromEntries(rows.map((a) => [a.code, a.id]));
  subs = {
    amr: await db.staff('+201000000001', 'data_collector'),
    mona: await db.staff('+201000000002', 'sales'),
    dina: await db.staff('+201000000003', 'system_reviewer'),
    noha: await db.staff('+201000000004', 'sales_manager'),
    ramy: await db.staff('+201000000005', 'sales_manager'),
    boss: await db.staff('+201000000006', 'executive'),
    far: await db.staff('+201000000007', 'data_collector'),
  };
  for (const who of ['amr', 'mona']) await db.areas(subs[who]!, '10th-of-ramadan');
  await db.areas(subs.far!, 'nasr-city');
  [amr, mona, dina, noha, ramy, boss, far] = [
    'amr',
    'mona',
    'dina',
    'noha',
    'ramy',
    'boss',
    'far',
  ].map((who) => as(subs[who]!)) as [Caller, Caller, Caller, Caller, Caller, Caller, Caller];
});

async function call<T = Result>(caller: Caller, fn: string, ...args: unknown[]): Promise<T> {
  const list = args.map((_, i) => `$${i + 1}`).join(', ');
  const values = args.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
  return (await db.as<{ r: T }>(caller, `select api.${fn}(${list}) as r`, values))[0]!.r;
}
const read = (id: string, caller = noha) => call<Seen>(caller, 'get_property', id);
const facts = (change: object = {}) => ({
  type: 'warehouse',
  areaId: area['10th-of-ramadan'],
  name: 'DEMO Warehouse',
  landM2: 500,
  specs: { fire_system: true },
  address: 'DEMO address',
  plot: `DEMO-${++phones}`,
  ownerName: 'DEMO Owner',
  ownerPhone: `+201100000${phones}`,
  ownerInformed: true,
  represented: false,
  location: null,
  ...change,
});
const whole = { area_m2: 400, height_m: 8.5, power_kva: 200, loading_doors: 2, frontage_m: null };
const input = (change: object = {}) => ({
  ...facts(),
  source: 'sales',
  measures: whole,
  offers: [{ operation: 'rent', price: '9500000' }],
  ...change,
});
const create = (caller: Caller, change: object = {}, key = crypto.randomUUID()) =>
  call(caller, 'create_property', key, input(change));
async function added(caller: Caller, change: object = {}) {
  const r = await create(caller, change);
  expect(r).toMatchObject({ ok: true });
  return r.id;
}
async function paper(caller: Caller, id: string, kind = 'ownership', verdict = 'clean') {
  const begun = await call(caller, 'begin_document_upload', 'property', id, kind);
  if (!begun.ok) return begun;
  const sha = 'a'.repeat(64);
  const type = kind === 'photo' ? 'image/jpeg' : 'application/pdf';
  const kept = await call(SERVER, 'register_document', begun.id, type, 10, sha);
  if (kept.ok) {
    const finding = verdict === 'clean' ? null : 'DEMO';
    await call(
      SERVER,
      'record_document_scan',
      begun.id,
      sha,
      verdict,
      finding,
      'DEMO',
      '2026-12-29',
    );
  }
  return kept;
}
const submit = async (caller: Caller, id: string) =>
  call(caller, 'submit_property', id, (await read(id)).version);
const CHECKED = { ownership: true, owner: true, licence: 'not_needed' };
async function review(
  caller: Caller,
  id: string,
  change: { checklist?: object; papers?: string[] } = {},
) {
  const seen = (await read(id)) as Seen & {
    documents: { id: string; kind: string; state: string }[];
  };
  const papers = seen.documents.filter((d) => d.kind !== 'photo' && d.state === 'available');
  const ids = change.papers ?? papers.map((d) => d.id);
  const checklist = change.checklist ?? CHECKED;
  return call(caller, 'review_property', id, seen.version, 'approve', checklist, ids, null);
}
const sendBack = async (caller: Caller, id: string, notes = 'DEMO notes') =>
  call(caller, 'review_property', id, (await read(id)).version, 'return', {}, [], notes);
/** Added by Mona and sent to the first review with its paper. */
async function submitted(change: object = {}) {
  const id = await added(mona, change);
  await paper(mona, id);
  expect(await submit(mona, id)).toMatchObject({ ok: true });
  return id;
}
const notices = async (who: string, id: string) =>
  (
    await db.admin<{ kind: string }>(
      `select n.kind from app.notifications n join app.staff s on s.id = n.staff_id
       join app.accounts a on a.id = s.account_id
       where a.auth_user_id = $1 and n.record_id = $2 order by n.id`,
      [subs[who], id],
    )
  ).map((n) => n.kind);

describe('lists shared with the contract', () => {
  it('are the same in the tables', async () => {
    const [row] = await db.admin<{ measures: string[]; specs: string[] }>(
      `select (select array_agg(distinct m) from app.property_types, unnest(measures) m) as measures,
              (select array_agg(distinct s) from app.property_types, unnest(specs) s) as specs`,
    );
    expect(row!.measures.sort()).toEqual([...MEASURES].sort());
    expect(row!.specs.sort()).toEqual([...SPEC_CODES].sort());
    const id = await added(mona);
    for (const source of PROPERTY_SOURCES)
      await db.admin(
        `update app.properties set source = $2::text, source_staff_id =
           case when $2::text in ('collector', 'sales') then added_by end where id = $1`,
        [id, source],
      );
  });
});

describe('adding a property', () => {
  it('AT-26: always has a component, also when nobody divided it', async () => {
    const seen = await read(await added(mona));
    expect(seen).toMatchObject({
      state: 'draft',
      round: 1,
      missing: [],
      refNo: expect.stringMatching(/^P-/) as string,
    });
    expect(seen.components).toMatchObject([{ kind: 'whole', areaM2: 400, heightM: 8.5 }]);
    expect(seen.scopes).toMatchObject([
      { whole: true, price: '9500000', componentIds: [seen.components[0]!.id] },
    ]);
    await expect(
      db.admin(`update app.components set active = false where property_id = $1`, [seen.id]),
    ).rejects.toThrow(/at least one component/);
  });

  it('adds one property when the same request arrives twice', async () => {
    const key = crypto.randomUUID();
    const body = input();
    const first = await call(mona, 'create_property', key, body);
    expect(await call(mona, 'create_property', key, body)).toEqual(first);
    expect((await call(mona, 'create_property', key, { ...body, name: 'Other' })).code).toBe(
      'KEY_REUSED',
    );
    // Another person’s key is theirs alone.
    expect((await call(noha, 'create_property', key, input())).id).not.toBe(first.id);
  });

  it('AT-72, T19: lets a collector add in their own area only, as a draft', async () => {
    const id = await added(amr, { source: 'collector' });
    expect(await read(id, amr)).toMatchObject({ state: 'draft', source: { kind: 'collector' } });
    expect((await create(far, { source: 'collector' })).code).toBe('FORBIDDEN');
    expect((await read(id, far)).code).toBe('NOT_FOUND');
    expect((await create(dina)).code).toBe('FORBIDDEN');
  });

  it('BR-74: gives the source to nobody who does not have that work', async () => {
    // A collector is the source of what they collect, whatever the request says.
    const id = await added(amr, { source: 'marketing' });
    expect(await read(id)).toMatchObject({ source: { kind: 'collector', staff: 'DEMO Staff' } });
    expect((await create(mona, { source: 'collector' })).code).toBe('INVALID_PROPERTY');
    expect(await read(await added(mona, { source: 'marketing' }))).toMatchObject({
      source: { kind: 'marketing', staff: null },
    });
  });

  it.each([
    ['a type that does not exist', { type: 'flat' }],
    ['a detail of another type', { specs: { corner: true } }],
    ['text where yes or no belongs', { specs: { fire_system: 'yes' } }],
    ['an owner without a number', { ownerPhone: null }],
    ['a commercial type in an industrial area', { type: 'shop', specs: {} }],
  ])('refuses %s', async (_what, change) =>
    expect((await create(mona, change)).code).toBe('INVALID_PROPERTY'),
  );

  it('BR-64: keeps no number of an owner who was not told', async () => {
    const phone = '+201200000001';
    const r = await create(mona, { ownerPhone: phone, ownerInformed: false });
    expect(r.code).toBe('OWNER_NOT_INFORMED');
    expect(await db.admin(`select 1 from app.contacts where phone_e164 = $1`, [phone])).toEqual([]);
  });

  it('never tells or changes the name behind a number we already know', async () => {
    const phone = '+201200000002';
    await db.admin(`insert into app.contacts (phone_e164, name) values ($1, 'DEMO Client')`, [
      phone,
    ]);
    const id = await added(amr, {
      source: 'collector',
      ownerPhone: phone,
      ownerName: 'DEMO Guess',
    });
    expect((await read(id, amr)).owner).toEqual({ name: 'DEMO Guess', phone });
    const [contact] = await db.admin(`select name from app.contacts where phone_e164 = $1`, [
      phone,
    ]);
    expect(contact).toEqual({ name: 'DEMO Client' });
    expect((await create(mona, { ownerPhone: '+201000000003' })).code).toBe('OWNER_IS_STAFF');
  });

  it('AT-61: shows other properties on the same plot or with the same owner', async () => {
    const first = await added(mona, { plot: 'قطعة ٩٩ / ب', ownerPhone: '+201200000003' });
    const plot = await added(mona, { plot: 'قطعه 99-ب' });
    const owner = await added(amr, { source: 'collector', ownerPhone: '+201200000003' });
    expect(await read(plot)).toMatchObject({
      lookAlikes: [{ id: first, samePlot: true, sameOwner: false }],
    });
    expect(await read(owner)).toMatchObject({
      lookAlikes: [{ id: first, samePlot: false, sameOwner: true }],
    });
    // The collector who did not enter this owner is not told that two properties share one.
    expect(await read(first, amr)).toMatchObject({ lookAlikes: [{ id: plot }] });
  });
});

describe('who sees what', () => {
  it('hides an owner from a collector who did not enter them, papers included', async () => {
    const id = await added(mona);
    await paper(mona, id);
    await paper(mona, id, 'photo');
    const seen = (await read(id, amr)) as Seen & { documents: { id: string; kind: string }[] };
    expect(seen).toMatchObject({ owner: null, ownerHidden: true });
    expect(seen.documents.map((d) => d.kind)).toEqual(['photo']);
    const [ownership] = await db.admin<{ id: string }>(
      `select id from app.documents where property_id = $1 and kind = 'ownership'`,
      [id],
    );
    expect((await call(amr, 'open_document', ownership!.id)).code).toBe('FORBIDDEN');
    expect((await call(amr, 'open_document', seen.documents[0]!.id)).ok).toBe(true);
    expect((await call(far, 'open_document', seen.documents[0]!.id)).code).toBe('NOT_FOUND');
  });

  it('AT-30: keeps address, plot and owner out of every list', async () => {
    const id = await added(mona, {
      address: 'SECRET street',
      plot: 'SECRET 7',
      ownerName: 'SECRET man',
    });
    const { properties } = await call<{ properties: { id: string }[] }>(
      noha,
      'list_properties',
      null,
      null,
      null,
      null,
      false,
      'added',
      true,
      1,
      100,
    );
    expect(properties.some((p) => p.id === id)).toBe(true);
    expect(JSON.stringify(properties)).not.toMatch(/SECRET|\+20/);
  });

  it('lists by area, words, state and what waits for the caller', async () => {
    const id = await submitted({ name: 'DEMO 100%_sure' });
    const list = async (
      caller: Caller,
      search: string | null,
      states: string[] | null = null,
      waiting = false,
    ) =>
      call<{ properties: { id: string }[]; total: number; code?: string }>(
        caller,
        'list_properties',
        search,
        null,
        null,
        states,
        waiting,
        'name',
        false,
        1,
        100,
      );
    expect((await list(noha, '100%_s')).properties.map((p) => p.id)).toEqual([id]);
    expect((await list(noha, '1__%')).total).toBe(0);
    expect((await list(far, null)).total).toBe(0);
    expect((await list(noha, '100%', ['verified'])).total).toBe(0);
    expect((await list(dina, '100%', null, true)).total).toBe(1);
    expect((await list(mona, '100%', null, true)).total).toBe(0);
    expect((await list(noha, '100%', null, true)).total).toBe(0);
    const page = await call<{ properties: unknown[]; total: number }>(
      noha,
      'list_properties',
      null,
      null,
      null,
      null,
      false,
      'size',
      true,
      2,
      1,
    );
    expect(page.properties).toHaveLength(1);
    expect(page.total).toBeGreaterThan(2);
  });

  it('is closed to roles without properties and to direct reading', async () => {
    const coordinator = as(await db.staff('+201000000020', 'coordinator'));
    const id = await added(mona);
    expect((await read(id, coordinator)).code).toBe('FORBIDDEN');
    expect((await call(coordinator, 'list_properties')).code).toBe('FORBIDDEN');
    // An executive reads, because they decide about sources, and changes nothing.
    expect(await read(id, boss)).toMatchObject({
      ok: true,
      can: { edit: false, offer: false, price: false },
    });
    for (const table of ['properties', 'property_private', 'property_reviews', 'notifications'])
      await expect(db.as(noha, `select * from app.${table}`)).rejects.toThrow(/permission denied/);
  });
});

describe('changing a property', () => {
  const update = async (caller: Caller, id: string, change: object, version?: number) =>
    call(caller, 'update_property', id, version ?? (await read(id)).version, facts(change));

  it('names the changed fields in the log and never their content', async () => {
    const id = await added(mona, { plot: 'DEMO 1' });
    expect((await update(mona, id, { address: 'SECRET street' })).ok).toBe(true);
    const [entry] = await db.admin<{ detail: { fields: string[] } }>(
      `select detail from app.audit_log where record_id = $1 and action = 'property.update'`,
      [id],
    );
    expect(entry!.detail.fields).toEqual(expect.arrayContaining(['address', 'plot', 'owner']));
    expect(JSON.stringify(entry)).not.toContain('SECRET');
  });

  it('refuses a stale edit and an area that the person does not cover', async () => {
    const id = await added(mona);
    expect((await update(mona, id, {}, 99)).code).toBe('STALE_VERSION');
    expect((await update(mona, id, { areaId: area['fifth-settlement'] })).code).toBe('FORBIDDEN');
  });

  it('BR-72: lets a collector change the price of any property in the area, and nothing else', async () => {
    const id = await added(mona);
    const { scopes, version } = await read(id);
    expect((await call(amr, 'set_scope_price', id, scopes[0]!.id, '7000000')).ok).toBe(true);
    expect((await read(id)).scopes[0]!.price).toBe('7000000');
    // The price is not a reviewed fact, so nobody else’s edit becomes stale.
    expect((await read(id)).version).toBe(version);
    expect((await update(amr, id, {})).code).toBe('FORBIDDEN');
    expect((await call(amr, 'add_scope', id, 'sale', null, null, null)).code).toBe('FORBIDDEN');
    expect((await submit(amr, id)).code).toBe('FORBIDDEN');
    expect((await call(far, 'set_scope_price', id, scopes[0]!.id, '1')).code).toBe('NOT_FOUND');
  });
});

describe('parts and offers', () => {
  const parts = async (id: string, list: object[]) =>
    call(mona, 'set_property_parts', id, (await read(id)).version, list, []);
  const part = (name: string, id: string | null = null) => ({
    ...whole,
    id,
    name,
    kind: 'building',
  });

  it('AT-27: sells only the whole property, whatever happens to its parts', async () => {
    const id = await added(mona, { offers: [{ operation: 'sale', price: '100' }] });
    const old = (await read(id)).components[0]!.id;
    expect((await parts(id, [part('A', old), part('B')])).ok).toBe(true);
    const seen = await read(id);
    expect(seen.scopes[0]!.componentIds.sort()).toEqual(seen.components.map((c) => c.id).sort());
    const [a, b] = seen.components.map((c) => c.id);
    expect((await call(mona, 'add_scope', id, 'sale', 'Half', [a], '50')).code).toBe(
      'SALE_SCOPE_PARTIAL',
    );
    expect((await call(mona, 'add_scope', id, 'rent', 'Half', [b], '50')).ok).toBe(true);
    expect((await call(mona, 'add_scope', id, 'sale', null, null, '50')).code).toBe('SCOPE_EXISTS');
    await expect(
      db.admin(
        `insert into app.scopes (property_id, operation, whole, name) values ($1, 'sale', false, 'x')`,
        [id],
      ),
    ).rejects.toThrow(/sale_is_whole/);
    await expect(
      db.admin(`delete from app.scope_components where scope_id = $1 and component_id = $2`, [
        seen.scopes[0]!.id,
        b,
      ]),
    ).rejects.toThrow(/does not match its components/);
    // B is offered by itself, so it cannot disappear.
    expect((await parts(id, [part('A', a)])).code).toBe('COMPONENT_IN_USE');
    expect((await parts(id, [part('A', a), part('A', b)])).code).toBe('INVALID_PROPERTY');
  });

  it('takes no part of another property', async () => {
    const [one, two] = [await added(mona), await added(mona)];
    const foreign = (await read(two)).components[0]!.id;
    expect((await parts(one, [part('A', foreign)])).code).toBe('INVALID_PROPERTY');
    expect((await call(mona, 'add_scope', one, 'rent', 'X', [foreign], '5')).code).toBe(
      'INVALID_PROPERTY',
    );
    const scope = (await read(one)).scopes[0]!.id;
    await expect(
      db.admin(`insert into app.scope_components values ($1, $2, $3)`, [scope, foreign, one]),
    ).rejects.toThrow(/foreign key/);
  });
});

describe('two reviews (BR-29, BR-73)', () => {
  it('T24: verifies after two different people, and tells the right ones', async () => {
    const id = await submitted();
    expect(await notices('dina', id)).toEqual(['property.first_review']);
    expect((await review(noha, id)).code).toBe('FORBIDDEN');
    expect((await review(dina, id)).ok).toBe(true);
    expect(await notices('noha', id)).toEqual(['property.second_review']);
    expect((await review(noha, id)).ok).toBe(true);
    expect(await read(id)).toMatchObject({ state: 'verified' });
    expect(await notices('mona', id)).toEqual(['property.verified']);
    const rows = await db.admin<{ step: number; papers: number }>(
      `select step, cardinality(document_ids) as papers from app.property_reviews where property_id = $1 order by step`,
      [id],
    );
    expect(rows).toEqual([
      { step: 1, papers: 1 },
      { step: 2, papers: 1 },
    ]);
    for (const sql of [
      `update app.property_reviews set notes = 'x'`,
      `delete from app.property_reviews`,
    ])
      await expect(db.admin(sql)).rejects.toThrow(/insert-only/);
  });

  it('AT-29, AT-73: stops the adder, an editor and the first reviewer, whatever their roles', async () => {
    const both = await db.staff('+201000000030', 'system_reviewer', 'sales_manager');
    const own = await added(as(both));
    await paper(as(both), own);
    await submit(as(both), own);
    expect((await review(as(both), own)).code).toBe('REVIEWER_IS_ADDER');

    const id = await submitted();
    expect((await review(as(both), id)).ok).toBe(true);
    expect((await review(as(both), id)).code).toBe('SAME_REVIEWER');
    expect(await read(id, as(both))).toMatchObject({
      can: { review: true, reviewBlocked: 'SAME_REVIEWER' },
    });

    await sendBack(ramy, id);
    await call(
      noha,
      'update_property',
      id,
      (await read(id)).version,
      facts({ name: 'Changed by Noha' }),
    );
    await submit(mona, id);
    await review(dina, id);
    expect((await review(noha, id)).code).toBe('REVIEWER_IS_EDITOR');
    expect((await review(ramy, id)).ok).toBe(true);
  });

  it('needs the ownership paper, scanned and seen', async () => {
    const id = await added(mona);
    await submit(mona, id);
    expect((await review(dina, id)).code).toBe('OWNERSHIP_MISSING');
    await paper(mona, id, 'ownership', 'infected');
    expect((await review(dina, id)).code).toBe('OWNERSHIP_MISSING');
    expect(await notices('mona', id)).toEqual(['document.blocked']);
    await paper(mona, id);
    // It arrived after the reviewer opened the page.
    expect((await review(dina, id, { papers: [] })).code).toBe('STALE_VERSION');
    expect((await review(dina, id)).ok).toBe(true);
  });

  it('checks the list against the papers', async () => {
    const id = await submitted({ represented: true });
    for (const checklist of [
      {},
      { ...CHECKED, owner: false },
      { ...CHECKED, licence: 'checked' },
      { ...CHECKED, authority: true },
    ])
      expect((await review(dina, id, { checklist })).code).toBe('CHECKLIST_INCOMPLETE');
    await paper(mona, id, 'authority');
    expect((await review(dina, id)).code).toBe('CHECKLIST_INCOMPLETE');
    expect((await review(dina, id, { checklist: { ...CHECKED, authority: true } })).ok).toBe(true);
  });

  it('closes the facts and the papers once they are approved', async () => {
    const id = await submitted();
    const edit = async () => call(mona, 'update_property', id, (await read(id)).version, facts());
    expect((await edit()).code).toBe('PROPERTY_LOCKED');
    // An upload that began before the approval and ends after it.
    const slow = await call(mona, 'begin_document_upload', 'property', id, 'ownership');
    await review(dina, id);
    const late = await call(
      SERVER,
      'register_document',
      slow.id,
      'application/pdf',
      10,
      'b'.repeat(64),
    );
    expect(late.code).toBe('PROPERTY_LOCKED');
    expect((await paper(mona, id)).code).toBe('PROPERTY_LOCKED');
    expect((await paper(mona, id, 'photo')).ok).toBe(true);
    await review(noha, id);
    expect((await edit()).code).toBe('PROPERTY_LOCKED');
  });

  it('starts both reviews again after a return and after reopening', async () => {
    const id = await submitted();
    await review(dina, id);
    expect((await sendBack(noha, id, ' ')).code).toBe('INVALID_PROPERTY');
    expect((await sendBack(noha, id)).ok).toBe(true);
    expect(await read(id)).toMatchObject({ state: 'returned', round: 2 });
    expect(await notices('mona', id)).toEqual(['property.returned']);
    await submit(mona, id);
    expect((await review(noha, id)).code).toBe('FORBIDDEN');
    await review(dina, id);
    await review(noha, id);

    const reopen = async (caller: Caller) =>
      call(caller, 'reopen_property', id, (await read(id)).version, 'DEMO new owner');
    expect((await reopen(amr)).code).toBe('FORBIDDEN');
    expect((await reopen(noha)).ok).toBe(true);
    expect(await read(id)).toMatchObject({ state: 'draft', round: 3 });
    expect((await reopen(noha)).code).toBe('PROPERTY_NOT_LOCKED');
  });

  it('lets a collector take back only what nobody has approved', async () => {
    const id = await added(amr, { source: 'collector' });
    await paper(amr, id);
    const reopen = async () =>
      call(amr, 'reopen_property', id, (await read(id)).version, 'DEMO typo');
    await submit(amr, id);
    expect((await reopen()).ok).toBe(true);
    await submit(amr, id);
    await review(dina, id);
    expect((await reopen()).code).toBe('FORBIDDEN');
  });

  it('says what is missing before the reviews', async () => {
    const id = await added(mona, { address: null, ownerName: null, ownerPhone: null, offers: [] });
    expect(await read(id)).toMatchObject({ missing: ['address', 'owner', 'offer'] });
    expect((await submit(mona, id)).code).toBe('PROPERTY_INCOMPLETE');
  });
});

describe('AT-74: the source changes only by a request that someone else approves', () => {
  it('keeps the old source on record', async () => {
    const id = await added(mona);
    const ask = (caller: Caller, source: string, staff: string | null = null) =>
      call(caller, 'request_source_change', id, source, staff, 'DEMO reason');
    expect((await ask(noha, 'collector')).code).toBe('INVALID_PROPERTY');
    const request = await ask(noha, 'owner');
    expect(request.ok).toBe(true);
    expect((await ask(mona, 'owner')).code).toBe('SOURCE_CHANGE_OPEN');
    expect((await call(noha, 'decide_source_change', request.id, true)).code).toBe(
      'TWO_PERSON_RULE',
    );
    expect((await call(mona, 'decide_source_change', request.id, true)).code).toBe('FORBIDDEN');
    expect(await read(id)).toMatchObject({ source: { kind: 'sales' } });
    expect((await call(boss, 'decide_source_change', request.id, true)).ok).toBe(true);
    expect(await read(id)).toMatchObject({
      source: { kind: 'owner', staff: null },
      sourceRequest: null,
    });
    expect((await call(boss, 'decide_source_change', request.id, false)).code).toBe(
      'SOURCE_CHANGE_CLOSED',
    );
    const changes = `select old_source, new_source from app.property_source_changes where property_id = $1`;
    expect(await db.admin(changes, [id])).toEqual([{ old_source: 'sales', new_source: 'owner' }]);
    expect(await notices('boss', id)).toEqual(['source.requested']);
    expect(await notices('noha', id)).toEqual(['source.approved']);
  });

  it('is not approved by the person who would gain from it', async () => {
    const id = await added(mona, { source: 'owner' });
    const [r] = await db.admin<{ id: string }>(
      `select s.id from app.staff s join app.accounts a on a.id = s.account_id where a.auth_user_id = $1`,
      [subs.ramy],
    );
    const request = await call(mona, 'request_source_change', id, 'sales', r!.id, 'DEMO reason');
    expect((await call(ramy, 'decide_source_change', request.id, true)).code).toBe(
      'TWO_PERSON_RULE',
    );
    expect((await call(noha, 'decide_source_change', request.id, false)).ok).toBe(true);
    expect(await read(id)).toMatchObject({ source: { kind: 'owner' } });
  });
});

describe('notifications', () => {
  interface Page {
    entries: { id: number; kind: string; read: boolean; recordName: string | null }[];
    unread: number;
  }
  it('belong to one person, and stay unread when they came later', async () => {
    const [first, second] = [await submitted(), await submitted()];
    const page = await call<Page>(dina, 'list_notifications', null, 2);
    expect(page.entries).toHaveLength(2);
    expect(page.entries[0]).toMatchObject({
      kind: 'property.first_review',
      recordName: 'DEMO Warehouse',
    });
    expect(page.unread).toBeGreaterThanOrEqual(2);
    expect(await call(dina, 'read_notifications', page.entries[1]!.id)).toMatchObject({
      unread: 1,
    });
    expect(
      (await call<Page>(noha, 'list_notifications')).entries.some(
        (n) => n.id === page.entries[0]!.id,
      ),
    ).toBe(false);
    expect([first, second]).toHaveLength(2);
    // No name of a person or a property is stored with a notice.
    const stored = await db.admin(`select detail from app.notifications where detail <> '{}'`);
    expect(JSON.stringify(stored)).not.toContain('DEMO W');
  });

  it('show the alerts of the messages to top management, once each', async () => {
    await db.admin(`select app.emit('alert.message_cap_near', '{"reserve":"public"}', 'day')`);
    await db.admin(`select app.emit('alert.message_cap_near', '{"reserve":"public"}', 'day')`);
    const { entries } = await call<Page>(boss, 'list_notifications');
    expect(entries.filter((n) => n.kind === 'alert.message_cap_near')).toHaveLength(1);
    const waiting = `select 1 from app.outbox where topic like 'alert.%' and sent_at is null`;
    expect(await db.admin(waiting)).toEqual([]);
  });
});

interface Listing {
  id: string;
  state: string;
  slug: string;
  price: string;
  askedPrice: string;
  version: number;
  blockers: string[];
  media: { id: string; documentId: string }[];
}
const listings = async (id: string, caller = noha) =>
  (await call<Result & { listings: Listing[] }>(caller, 'property_listings', id)).listings;
const one = async (id: string) => (await listings(id))[0]!;
const VISITOR: Caller = { role: 'anon' };
const visit = async (slug: string) =>
  call<{ available: boolean; listing?: Record<string, unknown>; similar?: unknown[] } | null>(
    VISITOR,
    'public_listing',
    slug,
  );
const onSale = async () => (await call<{ total: number }>(VISITOR, 'public_listings')).total;

async function verified(change: object = {}) {
  const id = await submitted(change);
  expect(await review(dina, id)).toMatchObject({ ok: true });
  expect(await review(noha, id)).toMatchObject({ ok: true });
  return id;
}
/** A verified property with a listing of its one offer, ready to publish. */
async function drafted(change: object = {}) {
  const id = await verified(change);
  const { id: scope, operation } = (await read(id)).scopes[0]!;
  // Nothing is advertised without the owner's recorded answer (BR-70).
  expect(
    await call(noha, 'record_owner_answer', id, operation, 'verbal', 'DEMO call'),
  ).toMatchObject({ ok: true });
  expect(await call(noha, 'create_listing', id, scope)).toMatchObject({ ok: true });
  return { id, scope, listing: (await one(id)).id };
}
const publish = async (caller: Caller, id: string, agreed = true) => {
  const l = await one(id);
  return call(caller, 'publish_listing', l.id, l.version, agreed);
};

describe('listings', () => {
  it('BR-29: exist only for a verified property', async () => {
    const id = await submitted();
    const scope = (await read(id)).scopes[0]!.id;
    expect((await call(noha, 'create_listing', id, scope)).code).toBe('NOT_VERIFIED');
  });

  it('are published by the sales manager, with the owner’s agreement and the version seen', async () => {
    const { id, scope, listing } = await drafted();
    expect((await call(noha, 'create_listing', id, scope)).code).toBe('LISTING_EXISTS');
    expect((await publish(mona, id)).code).toBe('FORBIDDEN');
    // BR-70: after a refused rate, only the publisher's own word lets it be advertised.
    const { operation } = (await read(id)).scopes[0]!;
    await call(noha, 'record_owner_answer', id, operation, 'refused', 'DEMO refused the rate');
    expect((await publish(noha, id, false)).code).toBe('OWNER_NOT_AGREED');
    expect((await call(noha, 'publish_listing', listing, 99, true)).code).toBe('STALE_VERSION');
    const before = await onSale();
    expect(await publish(noha, id)).toMatchObject({ ok: true });
    expect(await onSale()).toBe(before + 1);
    expect((await publish(noha, id)).code).toBe('LISTING_LIVE');
    expect(await visit((await one(id)).slug)).toMatchObject({ available: true });
  });

  it('AT-30, BR-30: show the public nothing about the owner or the exact place', async () => {
    const secret = {
      address: 'SECRET-ADDRESS',
      plot: 'SECRET-PLOT-91',
      ownerName: 'SECRET-OWNER',
      ownerPhone: '+201155555551',
      name: 'SECRET-NAME',
    };
    const { id } = await drafted(secret);
    await publish(noha, id);
    const slug = (await one(id)).slug;
    const all = JSON.stringify([await visit(slug), await call(VISITOR, 'public_listings')]);
    for (const value of Object.values(secret)) expect(all).not.toContain(value);
    expect(all).not.toContain('P-2026');
    expect(all).not.toContain('C-2026');
    await expect(db.as(VISITOR, 'select * from app.listings')).rejects.toThrow(/permission denied/);
  });

  it('keep their own price when the owner asks another (D-46)', async () => {
    const { id, scope, listing } = await drafted();
    await publish(noha, id);
    await call(noha, 'set_scope_price', id, scope, 9900000);
    expect(await one(id)).toMatchObject({ price: '9500000', askedPrice: '9900000' });
    await call(amr, 'set_listing_price', listing, 9700000);
    expect(await visit((await one(id)).slug)).toMatchObject({ listing: { price: '9700000' } });
  });

  it('BR-72: let a collector pause, confirm and reprice, but not write one', async () => {
    const { id, scope, listing } = await drafted();
    expect((await call(amr, 'create_listing', id, scope)).code).toBe('FORBIDDEN');
    await publish(noha, id);
    expect(await call(amr, 'confirm_listing', listing)).toMatchObject({ ok: true });
    expect(await call(amr, 'pause_listing', listing)).toMatchObject({ ok: true });
    expect((await call(far, 'pause_listing', listing)).code).toBe('NOT_FOUND');
  });

  it('leave the site when the property is reopened, and say so at their address', async () => {
    const { id } = await drafted();
    await publish(noha, id);
    const slug = (await one(id)).slug;
    await call(noha, 'reopen_property', id, (await read(id)).version, 'DEMO reason');
    expect((await one(id)).state).toBe('paused');
    expect(await visit(slug)).toMatchObject({ available: false });
    expect((await publish(noha, id)).code).toBe('LISTING_NOT_READY');
    expect(await visit('nosuchaddres')).toBeNull();
  });

  it('leave the site when their offer is removed', async () => {
    const { id, scope } = await drafted();
    await publish(noha, id);
    expect(await call(noha, 'remove_scope', id, scope)).toMatchObject({ ok: true });
    expect((await one(id)).state).toBe('paused');
    expect((await one(id)).blockers).toContain('offer_removed');
  });

  it('D-07, BR-75: publish nothing that came from a broker or from elsewhere', async () => {
    const { id } = await drafted();
    await db.admin(
      `update app.properties set source = 'broker', source_staff_id = null
      where id = $1`,
      [id],
    );
    expect((await publish(noha, id)).code).toBe('LISTING_NOT_READY');
  });

  it('show a photo only while published, and never change photos while public', async () => {
    const { id, listing } = await drafted();
    const photo = await paper(noha, id, 'photo');
    const begun = await call(noha, 'begin_listing_photo', listing, photo.id);
    expect(begun.ok).toBe(true);
    await expect(
      call(noha, 'register_listing_photo', begun.id, 'b'.repeat(64), 10, 4, 3),
    ).rejects.toThrow(/permission denied/);
    const seen = (await one(id)).version;
    await call(SERVER, 'register_listing_photo', begun.id, 'b'.repeat(64), 10, 4, 3);
    // A photo that arrived after the publisher looked is not published unseen.
    expect((await call(noha, 'publish_listing', listing, seen, true)).code).toBe('STALE_VERSION');
    const shown = () => call(VISITOR, 'public_media', begun.id);
    expect(await shown()).toBe(false);
    await publish(noha, id);
    expect(await shown()).toBe(true);
    expect((await call(noha, 'begin_listing_photo', listing, photo.id)).code).toBe('LISTING_LIVE');
    expect((await call(noha, 'remove_listing_photo', listing, begun.id)).code).toBe('LISTING_LIVE');
    await call(noha, 'pause_listing', listing);
    expect(await shown()).toBe(false);
    expect(await call(noha, 'remove_listing_photo', listing, begun.id)).toMatchObject({ ok: true });
    expect((await one(id)).media).toEqual([]);
  });

  it('filter by door, operation, type, area and size', async () => {
    const found = async (...args: unknown[]) =>
      (await call<{ total: number }>(VISITOR, 'public_listings', ...args)).total;
    const all = await found();
    expect(await found('industrial')).toBe(all);
    expect(await found('commercial')).toBe(0);
    expect(await found(null, 'sale')).toBe(0);
    expect(await found(null, null, 'warehouse', '10th-of-ramadan', 399, 401)).toBe(all);
    expect(await found(null, null, null, null, 500)).toBe(0);
  });
});

describe('requests, the acknowledgment and protection', () => {
  let hoda: Caller, privacy: string;
  let numbers = 0;
  beforeAll(async () => {
    hoda = as(await db.staff('+201000000008', 'coordinator'));
    privacy = await db.privacyText();
  });
  const terms = () =>
    db.admin(
      `with c as (insert into app.content_versions (kind, version_no, body_ar)
         values ('ack', 1, 'DEMO statement') on conflict do nothing returning 1)
       insert into app.policy_versions (version_no, effective_at, reason, values)
       select 2, now(), 'DEMO tax', values || '{"vat_rate": "0.14", "vat_mode": "added"}'
       from app.policy_versions where version_no = 1 on conflict do nothing`,
    );
  async function published() {
    const made = await drafted();
    await publish(noha, made.id);
    return { ...made, slug: (await one(made.id)).slug };
  }
  const form = (change: object = {}) => ({
    key: crypto.randomUUID(),
    name: 'DEMO Client',
    phone: `+2012000${String(++numbers).padStart(5, '0')}`,
    privacyVersionId: privacy,
    deviceHash: `device-${numbers}`,
    ipHash: `ip-${numbers}`,
    ...change,
  });
  async function ask(slug: string, change: object = {}) {
    const shown = await call<{ hash: string }>(VISITOR, 'listing_disclosure', slug);
    const data = form({ slug, disclosureHash: shown.hash, ...change });
    return { data, result: await call(SERVER, 'submit_viewing_request', data) };
  }
  const leadOf = async (phone: string) =>
    (
      await db.admin<{ id: string }>(
        `select l.id from app.leads l join app.contacts c on c.id = l.contact_id
         where c.phone_e164 = $1 order by l.created_at desc limit 1`,
        [phone],
      )
    )[0]!.id;
  const seen = <T = Record<string, unknown>>(id: string, caller = hoda) =>
    call<Result & T>(caller, 'read_lead', id);
  const protections = (phone: string) =>
    db.admin<{ state: string }>(
      `select p.state from app.protections p join app.contacts c on c.id = p.contact_id
       where c.phone_e164 = $1`,
      [phone],
    );
  /** What Meta would report: a reply to our message, from this number. */
  async function replies(lead: string, from: string | null, word: string, quoted = true) {
    const [message] = await db.admin<{ id: string }>(
      `update app.messages set provider_id = coalesce(provider_id, 'wamid.' || id)
       where record_id = $1 and type = 'ack_disclosure' returning id`,
      [lead],
    );
    const id = crypto.randomUUID();
    await call(SERVER, 'receive_webhook', 'meta', [
      {
        key: id,
        kind: 'reply',
        providerId: id,
        from,
        quotedId: quoted ? `wamid.${message!.id}` : null,
        text: word,
        at: new Date().toISOString(),
      },
    ]);
    await call(SERVER, 'process_webhook_events');
  }

  it('D-04: nothing can be asked for while the tax or the wording is unset', async () => {
    const { slug } = await published();
    expect(await call(VISITOR, 'listing_disclosure', slug)).toBeNull();
    await terms();
    expect(await call(VISITOR, 'listing_disclosure', slug)).toMatchObject({
      base: '9500000',
      commission: '2375000',
      vat: '332500',
      total: '2707500',
    });
  });

  it('BR-13, BR-48: a request opens a lead, a provisional protection and the message', async () => {
    const { slug } = await published();
    const { data, result } = await ask(slug);
    expect(result).toEqual({ ok: true });
    const id = await leadOf(data.phone);
    expect(await seen(id)).toMatchObject({
      stage: 'new',
      ack: 'pending',
      protection: { state: 'provisional' },
      acknowledgment: { state: 'pending', message: 'queued' },
    });
    // The same form again changes nothing, and asking again continues the same request.
    expect(await call(SERVER, 'submit_viewing_request', data)).toEqual({ ok: true });
    await ask(slug, { phone: data.phone, name: 'Someone else' });
    expect(await leadOf(data.phone)).toBe(id);
    expect(await seen(id)).toMatchObject({ knownName: 'DEMO Client' });
    expect(await protections(data.phone)).toHaveLength(1);
  });

  it('refuses other figures than those shown, a missing consent and a flood', async () => {
    const { slug } = await published();
    expect((await ask(slug, { disclosureHash: 'old' })).result.code).toBe('DISCLOSURE_CHANGED');
    expect((await ask(slug, { privacyVersionId: null })).result.code).toBe(
      'PRIVACY_CONSENT_REQUIRED',
    );
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await ask(slug, { deviceHash: 'one' })).result.code);
    expect(codes).toContain('RATE_LIMITED');
    await expect(db.as(VISITOR, `select api.submit_request('{}')`)).rejects.toThrow(
      /permission denied/,
    );
  });

  it('BR-50: only the same number, answering that message, completes it', async () => {
    const { slug } = await published();
    const { data } = await ask(slug);
    const id = await leadOf(data.phone);
    await replies(id, '+201299999999', 'موافق');
    await replies(id, data.phone, 'موافق', false);
    expect(await seen(id)).toMatchObject({ ack: 'pending' });
    await replies(id, data.phone, 'موافق');
    await replies(id, data.phone, 'موافق');
    expect(await seen(id)).toMatchObject({
      ack: 'completed',
      protection: { state: 'active' },
      acknowledgment: { method: 'whatsapp_reply' },
    });
    await expect(db.admin(`update app.acknowledgments set body = 'x'`)).rejects.toThrow();
  });

  it('BR-48: the message can be sent again until the acknowledgment is complete', async () => {
    const { slug } = await published();
    const { data } = await ask(slug);
    const id = await leadOf(data.phone);
    const sent = async () =>
      (
        await db.admin(
          `select 1 from app.messages where record_id = $1 and type = 'ack_disclosure'`,
          [id],
        )
      ).length;
    expect((await call(mona, 'send_acknowledgment', id)).code).toBe('FORBIDDEN');
    expect(await call(hoda, 'send_acknowledgment', id)).toMatchObject({ ok: true });
    expect(await sent()).toBe(2);
    await call(hoda, 'complete_acknowledgment', id, 'paper', 'DEMO paper');
    expect((await call(hoda, 'send_acknowledgment', id)).code).toBe('UNAVAILABLE');
    expect(await sent()).toBe(2);
  });

  it('BR-13: lapses after seven days, and completing it later starts again (D-54)', async () => {
    const { slug } = await published();
    const { data } = await ask(slug);
    const id = await leadOf(data.phone);
    await db.admin(
      `update app.protections set provisional_until = now() - interval '1 minute' where lead_id = $1`,
      [id],
    );
    expect(await seen(id)).toMatchObject({ protection: { state: 'lapsed' } });
    expect((await call(mona, 'complete_acknowledgment', id, 'paper', 'DEMO paper')).code).toBe(
      'FORBIDDEN',
    );
    expect(await call(hoda, 'complete_acknowledgment', id, 'paper', 'DEMO paper')).toMatchObject({
      ok: true,
    });
    expect((await protections(data.phone)).map((p) => p.state).sort()).toEqual([
      'active',
      'lapsed',
    ]);
  });

  it('BR-51: an accepted claim leaves no protection, a refused one keeps it', async () => {
    const { slug } = await published();
    for (const accept of [true, false]) {
      const { data } = await ask(slug, { priorKnowledge: 'DEMO I knew it' });
      const id = await leadOf(data.phone);
      expect((await call(noha, 'decide_prior_knowledge', id, accept, 'DEMO why')).code).toBe(
        'FORBIDDEN',
      );
      expect(await call(boss, 'decide_prior_knowledge', id, accept, 'DEMO why')).toMatchObject({
        ok: true,
      });
      expect((await protections(data.phone)).map((p) => p.state)).toEqual([
        accept ? 'removed' : 'provisional',
      ]);
    }
  });

  it('gives each role its own blocks on the home screen, and lists protections', async () => {
    const { slug } = await published();
    const { data } = await ask(slug, { priorKnowledge: 'DEMO saw it before' });
    const id = await leadOf(data.phone);
    type Blocks = Result & Record<string, { total: number; items: { id: string }[] } | undefined>;
    const home = (who: Caller) => call<Blocks>(who, 'home');
    const keys = async (who: Caller) => Object.keys(await home(who)).sort();
    expect(await keys(hoda)).toEqual(['ok', 'pendingAck', 'toSchedule', 'unassigned']);
    expect(await keys(mona)).toEqual(['ok', 'open', 'overdue']);
    expect(await keys(boss)).toEqual(['completions', 'map', 'ok', 'overdue', 'unassigned']);
    expect(await keys(amr)).toEqual(['myProperties', 'ok']);
    expect((await home(hoda)).pendingAck!.total).toBeGreaterThan(0);
    // Without the second factor there is nothing.
    expect((await home({ ...(hoda as Extract<Caller, { sub: string }>), aal: 'aal1' })).code).toBe(
      'FORBIDDEN',
    );

    const list = (who: Caller) =>
      call<Result & { total: number; protections: { leadId: string; claim: unknown }[] }>(
        who,
        'list_protections',
        1,
      );
    const all = await list(boss);
    expect(all.total).toBeGreaterThan(0);
    // The one with a claim to decide is on top.
    expect(all.protections[0]).toMatchObject({ claim: { state: 'pending' } });
    expect(all.protections.map((p) => p.leadId)).toContain(id);
    expect((await list(amr)).code).toBe('FORBIDDEN');
  });

  it('keep client details from those who do not work on requests, and follow the stages', async () => {
    const { slug } = await published();
    const { data } = await ask(slug);
    const id = await leadOf(data.phone);
    for (const who of [amr, dina]) expect((await seen(id, who)).code).toBe('FORBIDDEN');
    expect(await seen(id, mona)).toMatchObject({ phone: data.phone });
    expect(
      (await call(hoda, 'qualify_lead', id, (await seen<{ version: number }>(id)).version, null))
        .code,
    ).toBe('LEAD_WRONG_STAGE');
    await call(mona, 'log_lead_activity', id, 'call', 'DEMO call', null);
    const version = async () => (await seen<{ version: number }>(id)).version;
    expect(await call(hoda, 'qualify_lead', id, await version(), null)).toMatchObject({ ok: true });
    expect(await call(mona, 'close_lead', id, await version(), 'price', null)).toMatchObject({
      ok: true,
    });
    expect((await call(mona, 'log_lead_activity', id, 'note', 'x', null)).code).toBe('LEAD_CLOSED');
  });

  it('BR-64: a request taken by phone is recorded only after the client was told', async () => {
    const manual = {
      name: 'DEMO Caller',
      phone: '+201200099999',
      source: 'phone',
      operation: 'rent',
      segment: 'industrial',
      areas: ['10th-of-ramadan'],
      listingRef: null,
    };
    expect((await call(hoda, 'create_lead', { ...manual, informed: false })).code).toBe(
      'PRIVACY_CONSENT_REQUIRED',
    );
    expect(await call(hoda, 'create_lead', { ...manual, informed: true })).toMatchObject({
      ok: true,
    });
  });

  it('BR-62: a person with open requests hands them over before leaving', async () => {
    const lina = await db.staff('+201000000909', 'sales');
    await db.areas(lina, '10th-of-ramadan');
    const general = form({ operation: 'rent', segment: 'industrial', areas: ['10th-of-ramadan'] });
    expect(await call(SERVER, 'submit_request', general)).toEqual({ ok: true });
    const id = await leadOf(general.phone);
    const [ids] = await db.admin<{ lina: string; mona: string }>(
      `select (select s.id from app.staff s join app.accounts a on a.id = s.account_id
                where a.auth_user_id = $1) lina,
              (select s.id from app.staff s join app.accounts a on a.id = s.account_id
                where a.auth_user_id = $2) mona`,
      [lina, subs.mona],
    );
    await call(hoda, 'assign_lead', id, ids!.lina);
    expect((await call(boss, 'deactivate_staff', ids!.lina)).code).toBe('STAFF_HAS_OPEN_WORK');
    expect(await call(boss, 'hand_over_work', ids!.lina, ids!.mona)).toMatchObject({ moved: 1 });
    expect(await seen(id)).toMatchObject({ assigneeId: ids!.mona, kind: 'request' });
  });

  describe('viewings and attendance', () => {
    const later = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
    const PLACE = 'DEMO public square';
    const version = async (lead: string) => (await seen<{ version: number }>(lead)).version;
    const qualified = async (lead: string) => {
      await call(mona, 'log_lead_activity', lead, 'call', null, null);
      await call(hoda, 'qualify_lead', lead, await version(lead), null);
    };
    const schedule = (lead: string, ref: string | null = null, when = later()) =>
      call<Result>(hoda, 'schedule_viewing', lead, when, PLACE, ref);
    const codeOf = async (viewing: string) =>
      (
        await db.admin<{ code: string }>(
          `select code from app.viewing_codes where viewing_id = $1`,
          [viewing],
        )
      )[0]?.code;
    const viewingOf = async (lead: string) =>
      (await call<{ viewings: Viewing[] }>(hoda, 'lead_viewings', lead)).viewings[0]!;
    type Viewing = { id: string; version: number; triesLeft: number; state: string };
    const messages = (viewing: string) =>
      db.admin<{ id: string; state: string; params: Record<string, string> }>(
        `select id, state, params from app.messages where record_id = $1 and type = 'viewing_confirmed' order by created_at`,
        [viewing],
      );
    const today = (viewing: string) =>
      db.admin(`update app.viewings set starts_at = now() - interval '1 minute' where id = $1`, [
        viewing,
      ]);
    /** A listing request that is ready for a viewing. */
    async function ready() {
      const { slug } = await published();
      const { data } = await ask(slug);
      const lead = await leadOf(data.phone);
      await qualified(lead);
      return { lead, phone: data.phone };
    }

    it('is set only for a qualified request, for a time to come, with a public place', async () => {
      const { slug } = await published();
      const { data } = await ask(slug);
      const lead = await leadOf(data.phone);
      expect((await schedule(lead)).code).toBe('LEAD_WRONG_STAGE');
      await qualified(lead);
      const past = new Date(Date.now() - 60_000).toISOString();
      expect((await schedule(lead, null, past)).code).toBe('VALIDATION_FAILED');
      expect((await call(amr, 'schedule_viewing', lead, later(), PLACE, null)).code).toBe(
        'FORBIDDEN',
      );
      const made = await schedule(lead);
      expect(made).toMatchObject({ ok: true });
      expect(await seen(lead)).toMatchObject({ stage: 'viewing_set' });
      expect((await schedule(lead)).code).toBe('LEAD_WRONG_STAGE');
    });

    it('BR-18: the code is in no answer to staff and in no stored message', async () => {
      const { lead } = await ready();
      const id = (await schedule(lead)).id;
      const code = (await codeOf(id))!;
      expect(code).toMatch(/^\d{6}$/);
      const answers = JSON.stringify([
        await call(hoda, 'lead_viewings', lead),
        await call(hoda, 'list_viewings', '2000-01-01', 31),
        await seen(lead),
      ]);
      const [message] = await messages(id);
      expect(JSON.stringify(message)).not.toContain(code);
      expect(answers).not.toContain(`"${code}"`);
      await expect(db.as(hoda, `select code from app.viewing_codes`)).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        db.as(hoda, `select api.begin_message_send($1, '{}')`, [message!.id]),
      ).rejects.toThrow(/permission denied/);
      // The server receives it at the moment of sending, and only then.
      expect(await call(SERVER, 'begin_message_send', message!.id, { whatsapp: 1 })).toMatchObject({
        send: true,
        params: { code, meeting_point: PLACE },
      });
    });

    it('BR-17, BR-18: needs the day, the acknowledgment and the right code', async () => {
      const { lead, phone } = await ready();
      const id = (await schedule(lead)).id;
      const code = (await codeOf(id))!;
      const wrong = code === '000000' ? '000001' : '000000';
      const attend = (typed: string, who = hoda) =>
        call<Result>(who, 'record_attendance', id, typed);
      expect((await attend(code)).code).toBe('VIEWING_NOT_TODAY');
      await today(id);
      expect((await attend(code)).code).toBe('ACK_PENDING');
      await replies(lead, phone, 'موافق');
      for (let i = 0; i < 3; i++) expect((await attend(wrong)).code).toBe('VIEWING_CODE_WRONG');
      expect((await attend(code)).code).toBe('VIEWING_CODE_LOCKED');
      const before = await viewingOf(lead);
      expect(before.triesLeft).toBe(0);
      const old = (await codeOf(id))!;
      expect(await call(hoda, 'change_viewing', id, before.version, later(), PLACE)).toMatchObject({
        ok: true,
      });
      await today(id);
      // The code sent before the change no longer works.
      if ((await codeOf(id)) !== old) expect((await attend(old)).code).toBe('VIEWING_CODE_WRONG');
      expect(await attend((await codeOf(id))!, mona)).toMatchObject({ ok: true });
      expect(await seen(lead)).toMatchObject({ stage: 'viewed' });
      expect(await codeOf(id)).toBeUndefined();
      expect((await attend(code)).code).toBe('VIEWING_NOT_OPEN');
      await expect(db.admin(`delete from app.attendance_records`)).rejects.toThrow();
    });

    it('D-40: cancelling needs a reason, returns the request and drops unsent messages', async () => {
      const { lead } = await ready();
      const id = (await schedule(lead)).id;
      const { version: v } = await viewingOf(lead);
      expect((await call(hoda, 'cancel_viewing', id, v, 'lead_closed', null)).code).toBe(
        'VALIDATION_FAILED',
      );
      expect((await call(hoda, 'cancel_viewing', id, v + 1, 'other', null)).code).toBe(
        'STALE_VERSION',
      );
      expect(await call(hoda, 'cancel_viewing', id, v, 'client_no_show', null)).toMatchObject({
        ok: true,
      });
      expect(await seen(lead)).toMatchObject({ stage: 'qualified' });
      expect((await messages(id)).map((m) => m.state)).toEqual(['skipped']);
      const second = (await schedule(lead)).id;
      await call(hoda, 'close_lead', lead, await version(lead), 'price', null);
      expect((await viewingOf(lead)).state).toBe('cancelled');
      expect(await codeOf(second)).toBeUndefined();
    });

    it('D-41: the first viewing of a general request ties it to a listing', async () => {
      const { id: property, slug } = await published();
      const general = form({
        operation: 'rent',
        segment: 'industrial',
        areas: ['10th-of-ramadan'],
      });
      await call(SERVER, 'submit_request', general);
      const lead = await leadOf(general.phone);
      await qualified(lead);
      expect((await schedule(lead, 'nothing')).code).toBe('UNAVAILABLE');
      expect(await protections(general.phone)).toHaveLength(0);
      const [{ ref_no: ref }] = (await db.admin<{ ref_no: string }>(
        `select ref_no from app.listings where property_id = $1`,
        [property],
      )) as [{ ref_no: string }];
      expect(await schedule(lead, ref)).toMatchObject({ ok: true });
      expect(await seen(lead)).toMatchObject({
        stage: 'viewing_set',
        kind: 'listing',
        ack: 'pending',
        protection: { state: 'provisional' },
      });
      // The same client cannot hold a second request on the same property.
      await ask(slug, { phone: '+201200055555' });
      const again = form({
        phone: '+201200055555',
        operation: 'rent',
        segment: 'industrial',
        areas: [],
      });
      await call(SERVER, 'submit_request', again);
      const other = await leadOf(again.phone);
      await qualified(other);
      expect((await schedule(other, ref)).code).toBe('CLIENT_HAS_LEAD');
    });

    it('shows each person the viewings of their own areas, and what waits', async () => {
      const { lead } = await ready();
      const id = (await schedule(lead)).id;
      await today(id);
      type Week = { waiting: { id: string }[]; viewings: { id: string }[]; today: string };
      const week = await call<Week>(mona, 'list_viewings', '2000-01-01', 7);
      expect(week.waiting.map((w) => w.id)).toContain(id);
      expect((await call<Result>(amr, 'list_viewings', '2000-01-01', 7)).code).toBe('FORBIDDEN');
      const stranger = await db.staff('+201000000012', 'sales');
      await db.areas(stranger, 'fifth-settlement');
      const elsewhere = as(stranger);
      expect((await call<Week>(elsewhere, 'list_viewings', week.today, 7)).viewings).toEqual([]);
      expect((await call(elsewhere, 'record_attendance', id, '000000')).code).toBe('NOT_FOUND');
    });
  });

  describe('referrals and adverts found elsewhere (BR-33, 34, 65, 75)', () => {
    let owners = 0;
    const referral = (change: object = {}) => ({
      key: crypto.randomUUID(),
      name: 'DEMO Referrer',
      phone: `+2012100${String(++owners).padStart(5, '0')}`,
      privacyVersionId: privacy,
      ownerName: 'DEMO Secret Owner',
      ownerPhone: `+2012200${String(owners).padStart(5, '0')}`,
      ownerAware: true,
      type: 'warehouse',
      area: '10th-of-ramadan',
      operation: 'rent',
      areaM2: 700,
      deviceHash: `referrer-${owners}`,
      ipHash: `referrer-${owners}`,
      ...change,
    });
    interface Row {
      id: string;
      state: string;
      owner_name: string | null;
      owner_phone: string | null;
      first_ref: string | null;
      ref_no: string;
      version: number;
      property_id: string | null;
    }
    const rowOf = async (id: string) =>
      (await db.admin<Row>(`select * from app.prospects where id = $1`, [id]))[0]!;
    async function referred(change: object = {}) {
      const data = referral(change);
      expect(await call(SERVER, 'submit_referral', data)).toEqual({ ok: true });
      const [row] = await db.admin<Row>(
        `select p.* from app.prospects p join app.contacts c on c.id = p.referrer_contact_id
         where c.phone_e164 = $1`,
        [data.phone],
      );
      return { data, row: row! };
    }
    const decide = async (caller: Caller, id: string, outcome: string) =>
      call(caller, 'decide_prospect', id, (await rowOf(id)).version, outcome);
    const listed = (caller: Caller, kind: string) =>
      call<Result & { items: { id: string }[] }>(caller, 'list_prospects', kind);
    const thread = (change: object = {}) => ({
      type: 'warehouse',
      areaId: area['10th-of-ramadan'],
      foundWhere: 'DEMO group',
      link: 'https://example.com/advert',
      ownerName: null,
      ownerPhone: `+2012300${String(++owners).padStart(5, '0')}`,
      notes: null,
      ...change,
    });
    const addThread = (caller: Caller, data: object, key = crypto.randomUUID()) =>
      call<Result & { firstRef: string | null }>(caller, 'add_thread', key, data);

    it('tells the referrer the number of the referral, and sends the owner nothing', async () => {
      const { data, row } = await referred();
      expect(row).toMatchObject({ state: 'new', owner_phone: data.ownerPhone });
      expect(row.ref_no).toMatch(/^REF-/);
      const sent = await db.admin<{ recipient: string; params: object }>(
        `select recipient, params from app.messages where record_id = $1`,
        [row.id],
      );
      expect(sent).toEqual([{ recipient: data.phone, params: { ref: row.ref_no } }]);
      expect(JSON.stringify(sent)).not.toContain(data.ownerPhone);
      expect((await call(SERVER, 'submit_referral', referral({ ownerAware: false }))).ok).toBe(
        false,
      );
      expect(
        (await call(SERVER, 'submit_referral', referral({ privacyVersionId: null }))).code,
      ).toBe('PRIVACY_CONSENT_REQUIRED');
      const refused = referral({ ownerAware: false });
      await call(SERVER, 'submit_referral', refused);
      // The same form again is still refused, never answered as received.
      expect((await call(SERVER, 'submit_referral', refused)).code).toBe('VALIDATION_FAILED');
      await expect(db.as(VISITOR, `select api.submit_referral('{}')`)).rejects.toThrow(
        /permission denied/,
      );
    });

    it('AT-33: the first source of a number wins, and the answer does not say which', async () => {
      const first = await referred();
      const again = await referred({ ownerPhone: first.data.ownerPhone });
      expect(again.row).toMatchObject({
        state: 'duplicate',
        first_ref: first.row.ref_no,
        owner_name: null,
        owner_phone: null,
      });
      const advert = await addThread(amr, thread({ ownerPhone: first.data.ownerPhone }));
      expect(advert).toMatchObject({ ok: true, firstRef: first.row.ref_no });
      // A number that is already on a property was proven before either.
      const known = '+201239999999';
      await added(mona, { ownerPhone: known });
      expect((await referred({ ownerPhone: known })).row).toMatchObject({
        state: 'duplicate',
        first_ref: expect.stringMatching(/^P-/),
      });
    });

    it('BR-65: a refusal leaves nothing about the owner anywhere', async () => {
      const { data, row } = await referred({ ownerName: 'DEMO Refusing Person' });
      expect(await decide(hoda, row.id, 'contacted')).toMatchObject({ ok: true });
      expect((await decide(hoda, row.id, 'contacted')).code).toBe('VALIDATION_FAILED');
      expect(await decide(hoda, row.id, 'refused')).toMatchObject({ ok: true });
      expect((await decide(hoda, row.id, 'agreed')).code).toBe('VALIDATION_FAILED');
      for (const table of [
        'prospects',
        'prospect_events',
        'contacts',
        'messages',
        'audit_log',
        'notifications',
        'public_submissions',
        'idempotency_keys',
        'outbox',
      ]) {
        const [found] = await db.admin<{ n: number }>(
          `select count(*)::int as n from app.${table} t
           where t::text like '%' || $1 || '%' or t::text like '%DEMO Refusing%'`,
          [data.ownerPhone],
        );
        expect([table, found!.n]).toEqual([table, 0]);
      }
    });

    it('BR-65: a refused advert keeps no text that could name the owner', async () => {
      const made = await addThread(amr, thread({ foundWhere: 'DEMO page of Some Person' }));
      await decide(amr, made.id, 'refused');
      expect(await rowOf(made.id)).toMatchObject({ owner_phone: null, found_where: null });
    });

    it('BR-72: each list is for its own people, within their areas', async () => {
      const { row } = await referred({ area: 'nasr-city' });
      const ids = async (caller: Caller) =>
        (await listed(caller, 'referral')).items.map((i) => i.id);
      expect(await ids(hoda)).toContain(row.id);
      // Mona sells in 10th of Ramadan only; a collector never sees a referral.
      expect(await ids(mona)).not.toContain(row.id);
      expect((await listed(amr, 'referral')).code).toBe('FORBIDDEN');
      expect((await call(amr, 'decide_prospect', row.id, 1, 'agreed')).code).toBe('NOT_FOUND');
      expect((await decide(mona, row.id, 'agreed')).code).toBe('NOT_FOUND');
      expect((await listed(hoda, 'thread')).code).toBe('FORBIDDEN');
      await addThread(amr, thread());
      expect((await listed(far, 'thread')).items).toEqual([]);
      expect((await addThread(far, thread())).code).toBe('FORBIDDEN');
    });

    it('keeps one advert for one form, however often it is sent', async () => {
      const key = crypto.randomUUID();
      const data = thread();
      const made = await addThread(amr, data, key);
      expect(await addThread(amr, data, key)).toEqual(made);
    });

    it('D-61: nobody picks "referrer" or "external" by hand', async () => {
      for (const source of ['referrer', 'external']) {
        expect((await create(mona, { source })).code).toBe('INVALID_PROPERTY');
        const id = await added(mona);
        const asked = await call(noha, 'request_source_change', id, source, null, 'DEMO reason');
        expect(asked.code).toBe('INVALID_PROPERTY');
      }
      await expect(
        db.as(mona, `select app.create_property($1, '{}')`, [crypto.randomUUID()]),
      ).rejects.toThrow(/permission denied/);
    });

    it('D-65: a number waiting on a referral or an advert is not added by hand', async () => {
      const { data, row } = await referred();
      const ownerPhone = data.ownerPhone;
      expect((await create(mona, { ownerPhone })).code).toBe('OWNER_NUMBER_KNOWN');
      // Nor typed into a property afterwards.
      const id = await added(mona);
      const changed = await call(
        mona,
        'update_property',
        id,
        (await read(id)).version,
        facts({ ownerPhone }),
      );
      expect(changed.code).toBe('OWNER_NUMBER_KNOWN');
      // Once it has become a property, the owner may have others.
      await decide(hoda, row.id, 'agreed');
      const made = await call(
        mona,
        'draft_from_prospect',
        row.id,
        crypto.randomUUID(),
        input({ ownerPhone }),
      );
      expect(made).toMatchObject({ ok: true });
      expect((await create(mona, { ownerPhone })).ok).toBe(true);
    });

    it('D-65: an answered form is answered the same after a referral arrives', async () => {
      const ownerPhone = '+201239999111';
      const key = crypto.randomUUID();
      const data = input({ ownerPhone });
      const first = await call(mona, 'create_property', key, data);
      await db.admin(
        `update app.prospects set owner_phone = $1 where state = 'new' and id =
           (select id from app.prospects where state = 'new' limit 1)`,
        [ownerPhone],
      );
      expect(await call(mona, 'create_property', key, data)).toEqual(first);
    });

    it('BR-74, BR-75: a draft says where it came from, and an advert’s cannot be published', async () => {
      const property = () => input({ ownerPhone: `+2012400${String(++owners).padStart(5, '0')}` });
      const draft = (caller: Caller, id: string, data = property()) =>
        call(caller, 'draft_from_prospect', id, crypto.randomUUID(), data);
      const source = async (id: string) =>
        (
          await db.admin<{ source: string; source_staff_id: string | null; state: string }>(
            `select source, source_staff_id, state from app.properties where id = $1`,
            [id],
          )
        )[0];

      const { row } = await referred();
      expect((await draft(mona, row.id)).code).toBe('VALIDATION_FAILED');
      await decide(hoda, row.id, 'agreed');
      expect((await draft(hoda, row.id)).code).toBe('FORBIDDEN');
      const made = await draft(mona, row.id);
      expect(made).toMatchObject({ ok: true });
      expect(await source(made.id)).toEqual({
        source: 'referrer',
        source_staff_id: null,
        state: 'draft',
      });
      expect(await rowOf(row.id)).toMatchObject({ state: 'converted', property_id: made.id });
      expect((await draft(mona, row.id)).id).toBe(made.id);

      // A number first typed at conversion cannot take a place that someone else holds.
      const held = await referred();
      const silent = await addThread(amr, thread({ ownerPhone: null }));
      await decide(amr, silent.id, 'agreed');
      const taking = input({ ownerPhone: held.data.ownerPhone });
      expect((await draft(amr, silent.id, taking)).code).toBe('OWNER_NUMBER_KNOWN');

      // The collector's own additions are credited to them; an advert's property is not.
      const advert = await addThread(amr, thread());
      await decide(amr, advert.id, 'agreed');
      const found = await draft(amr, advert.id);
      expect(await source(found.id)).toMatchObject({ source: 'external', source_staff_id: null });

      const listing = await drafted();
      await db.admin(
        `update app.properties set source = 'external', source_staff_id = null where id = $1`,
        [listing.id],
      );
      expect((await one(listing.id)).blockers).toContain('owner_agreement');
    });
  });

  describe('the documented agreement and the deal (BR-22, BR-28)', () => {
    let sara: Caller, saraSub: string;
    beforeAll(async () => {
      await terms();
      saraSub = await db.staff('+201000000951', 'sales');
      await db.areas(saraSub, '10th-of-ramadan');
      sara = as(saraSub);
    });
    const staffId = async (caller: Caller) =>
      (await db.as<{ id: string }>(caller, `select authz.staff_id() as id`))[0]!.id;
    const stateOf = async (id: string) => (await listings(id)).map((l) => l.state).sort();
    const today = () => new Date().toISOString().slice(0, 10);
    const agreed = (change: object = {}) => ({
      value: '12000000',
      months: 36,
      clientAgreedOn: today(),
      ownerAgreedOn: today(),
      messageChannel: 'whatsapp',
      messageOn: today(),
      messageText: 'DEMO both sides agreed by message',
      ...change,
    });

    /** A rented-out warehouse of two halls: one listing for all of it, one for hall B. */
    async function halls(offers: { operation: string; price: string }[] = [], alsoHallA = false) {
      const id = await added(mona, {
        offers: [{ operation: 'rent', price: '9500000' }, ...offers],
      });
      const [first] = (await read(id)).components;
      expect(
        await call(
          mona,
          'set_property_parts',
          id,
          (await read(id)).version,
          [
            { ...whole, id: first!.id, name: 'DEMO hall A', kind: 'unit' },
            { ...whole, name: 'DEMO hall B', kind: 'unit' },
          ],
          [],
        ),
      ).toMatchObject({ ok: true });
      const hallB = (await read(id)).components.find((c) => c.name === 'DEMO hall B')!.id;
      expect(
        await call(mona, 'add_scope', id, 'rent', 'DEMO hall B', [hallB], '4000000'),
      ).toMatchObject({ ok: true });
      if (alsoHallA) {
        expect(
          await call(mona, 'add_scope', id, 'rent', 'DEMO hall A', [first!.id], '3000000'),
        ).toMatchObject({ ok: true });
      }
      await paper(mona, id);
      expect(await submit(mona, id)).toMatchObject({ ok: true });
      expect(await review(dina, id)).toMatchObject({ ok: true });
      expect(await review(noha, id)).toMatchObject({ ok: true });
      for (const operation of new Set((await read(id)).scopes.map((s) => s.operation))) {
        await call(noha, 'record_owner_answer', id, operation, 'verbal', 'DEMO call');
      }
      const scopes = (await read(id)).scopes;
      const slugs: Record<string, string> = {};
      for (const scope of scopes) {
        const made = await call(noha, 'create_listing', id, scope.id);
        expect(made).toMatchObject({ ok: true });
        const l = (await listings(id)).find((x) => x.id === made.id)!;
        expect(await call(noha, 'publish_listing', l.id, l.version, true)).toMatchObject({
          ok: true,
        });
        const key =
          scope.operation === 'sale'
            ? 'sale'
            : scope.whole
              ? 'whole'
              : scope.componentIds[0] === hallB
                ? 'hall'
                : 'hallA';
        slugs[key] = l.slug;
      }
      return { id, slugs, hallB };
    }
    /** A client of one listing, with an agreement written down. */
    async function client(slug: string, change: object = {}) {
      const { data } = await ask(slug);
      const lead = await leadOf(data.phone);
      const made = await call(sara, 'record_agreement', lead, agreed(change));
      expect(made).toMatchObject({ ok: true });
      return { lead, agreement: made.id, phone: data.phone };
    }
    const open = (agreement: string, key = crypto.randomUUID(), who = sara) =>
      call(who, 'create_deal', agreement, key);
    interface Deal extends Result {
      refNo: string;
      stage: string;
      version: number;
      ownerId: string;
      parts: { name: string; locked: boolean }[];
      parties: {
        capacity: string;
        name: string;
        evidence: Record<string, unknown>;
        since: Record<string, unknown>;
      }[];
      history: { to: string; reason: string | null }[];
      can: { document: boolean; end: boolean };
    }
    const deal = (id: string, who = sara) => call<Deal>(who, 'read_deal', id);
    const move = async (id: string, who = sara) =>
      call(who, 'move_deal_to_documentation', id, (await deal(id)).version);
    const end = async (id: string, outcome = 'cancelled', who = sara) =>
      call(who, 'end_deal', id, (await deal(id)).version, outcome, 'DEMO reason');

    it('writes down an agreement only for a listing request, with its evidence', async () => {
      const { slugs } = await halls();
      const { data } = await ask(slugs.hall!);
      const lead = await leadOf(data.phone);
      const record = (change: object, who = sara) =>
        call(who, 'record_agreement', lead, agreed(change));
      expect((await record({ months: null })).code).toBe('VALIDATION_FAILED');
      expect((await record({ ownerAgreedOn: '2099-01-01' })).code).toBe('VALIDATION_FAILED');
      expect((await record({}, hoda)).code).toBe('FORBIDDEN');
      expect((await record({}, amr)).code).toBe('FORBIDDEN');

      // The written paper belongs to the request, and only a clean one counts.
      const begun = await call(sara, 'begin_document_upload', 'lead', lead, 'agreement_evidence');
      expect(begun).toMatchObject({ ok: true });
      const sha = 'b'.repeat(64);
      await call(SERVER, 'register_document', begun.id, 'application/pdf', 10, sha);
      const paperOnly = {
        documentId: begun.id,
        messageChannel: null,
        messageOn: null,
        messageText: null,
      };
      expect((await record(paperOnly)).code).toBe('DOCUMENT_NOT_READY');
      await call(SERVER, 'record_document_scan', begun.id, sha, 'clean', null, 'DEMO', today());
      expect(await record(paperOnly)).toMatchObject({ ok: true });
      expect(await call(hoda, 'get_document', begun.id)).toMatchObject({ ok: true });
      expect((await call(amr, 'get_document', begun.id)).code).toBe('NOT_FOUND');
    });

    it('locks its parts, reserves every listing that shares one, and runs once', async () => {
      const { id, slugs } = await halls();
      const first = await client(slugs.hall!);
      const second = await client(slugs.whole!);
      const key = crypto.randomUUID();
      const made = await open(first.agreement, key);
      expect(made).toMatchObject({ ok: true });
      // CC-09: the same key again is the same deal.
      expect(await open(first.agreement, key)).toEqual(made);
      expect((await open(second.agreement, key)).code).toBe('KEY_REUSED');
      expect((await open(first.agreement)).code).toBe('LEAD_CLOSED');

      const view = await deal(made.id);
      expect(view).toMatchObject({ stage: 'preliminary', ownerId: await staffId(sara) });
      expect(view.parts).toEqual([{ name: 'DEMO hall B', locked: true, until: null }]);
      expect(await stateOf(id)).toEqual(['reserved', 'reserved']);
      expect((await seen<{ stage: string }>(first.lead)).stage).toBe('deal');
      expect((await call(sara, 'close_lead', first.lead, 1, 'DEMO', null)).code).toBe(
        'LEAD_CLOSED',
      );
      // BR-28: the whole warehouse holds hall B, so it cannot be taken.
      expect((await open(second.agreement)).code).toBe('COMPONENT_LOCKED');
      const [other] = (await listings(id)).filter((l) => l.slug === slugs.whole);
      expect(other!.blockers).toContain('component_locked');

      // CC-03: the parts under a deal keep their shape, and their offer stays.
      const property = await read(id);
      await call(mona, 'reopen_property', id, property.version, 'DEMO edit');
      const now = await read(id);
      const parts = now.components.map((c) => ({ ...whole, id: c.id, name: c.name, kind: 'unit' }));
      expect((await call(mona, 'set_property_parts', id, now.version, parts, [])).code).toBe(
        'COMPONENT_LOCKED',
      );
      const hall = now.scopes.find((s) => !s.whole)!.id;
      expect((await call(mona, 'remove_scope', id, hall)).code).toBe('COMPONENT_LOCKED');
    });

    it('ends no deal while a claim on the client is open, by either way (BR-25)', async () => {
      const { slugs } = await halls();
      const first = await client(slugs.whole!);
      const made = await open(first.agreement);
      const [lead] = await db.admin<{ ref_no: string }>(
        'select ref_no from app.leads where id = $1',
        [first.lead],
      );
      const claim = await call(hoda, 'open_claim', lead!.ref_no, null, 'DEMO reason');
      expect(claim).toMatchObject({ ok: true });
      expect((await end(made.id)).code).toBe('HAS_ENTITLEMENT');
      expect((await end(made.id, 'not_completed')).code).toBe('HAS_ENTITLEMENT');
      await db.admin(
        `update app.claims set state = 'withdrawn', withdraw_reason = 'DEMO reason',
           withdrawn_by = (select id from app.staff where id <> opened_by limit 1),
           withdrawn_at = now()
         where id = $1`,
        [claim.id],
      );
      expect(await end(made.id)).toMatchObject({ ok: true });
    });

    it('moves only forward, and frees everything when it ends without completion', async () => {
      const { id, slugs } = await halls();
      const first = await client(slugs.whole!);
      const made = await open(first.agreement);
      expect(await move(made.id)).toMatchObject({ ok: true });
      expect((await move(made.id)).code).toBe('INVALID_TRANSITION');
      expect((await end(made.id, 'completed')).code).toBe('VALIDATION_FAILED');
      expect((await call(sara, 'end_deal', made.id, 1, 'cancelled', 'DEMO reason')).code).toBe(
        'STALE_VERSION',
      );
      expect(await end(made.id, 'not_completed')).toMatchObject({ ok: true });
      expect((await end(made.id)).code).toBe('INVALID_TRANSITION');
      const view = await deal(made.id);
      expect(view.history.map((h) => h.to)).toEqual([
        'not_completed',
        'documentation',
        'preliminary',
      ]);
      expect(view.parts.every((p) => !p.locked)).toBe(true);
      expect(view.can).toMatchObject({ document: false, end: false, confirm: false });
      // Back to a person to publish again, and the client is worked on again.
      expect(await stateOf(id)).toEqual(['paused', 'paused']);
      expect((await seen<{ stage: string }>(first.lead)).stage).toBe('qualified');
      expect((await open(first.agreement)).code).toBe('AGREEMENT_USED');
    });

    it('BR-27, D-08: sells only the whole property, and nothing while a part is leased', async () => {
      const { slugs, id } = await halls([{ operation: 'sale', price: '900000000' }]);
      const tenant = await client(slugs.hall!);
      const buyer = await client(slugs.sale!, { months: null, value: '900000000' });
      const lease = await open(tenant.agreement);
      expect(lease).toMatchObject({ ok: true });
      expect((await open(buyer.agreement)).code).toBe('COMPONENT_LOCKED');

      // BR-59: a lease that has ended frees its parts with no job having run.
      await db.admin(
        `update app.scope_locks set expires_on = current_date - 2 where deal_id = $1`,
        [lease.id],
      );
      expect(await open(buyer.agreement)).toMatchObject({ ok: true });
      expect((await deal(lease.id)).parts.every((p) => !p.locked)).toBe(true);
      // The lease ended, so its listings went back to a person before the sale took the parts.
      expect(await stateOf(id)).toEqual(['paused', 'paused', 'paused']);
    });

    it('waits for an open viewing to be settled first', async () => {
      const { slugs } = await halls();
      const found = await client(slugs.hall!);
      await db.admin(
        `insert into app.viewings (lead_id, listing_id, starts_at, meeting_point, created_by)
         select l.id, l.listing_id, now() + interval '1 day', 'DEMO square', $2
         from app.leads l where l.id = $1`,
        [found.lead, await staffId(sara)],
      );
      expect((await open(found.agreement)).code).toBe('VIEWING_STILL_OPEN');
    });

    it('BR-20: keeps what was held about each party, whatever happens later', async () => {
      const { slugs } = await halls();
      const found = await client(slugs.hall!);
      const made = await open(found.agreement);
      const before = (await deal(made.id)).parties;
      expect(before.map((p) => [p.capacity, p.name])).toEqual([
        ['client', 'DEMO Client'],
        ['owner', 'DEMO Owner'],
      ]);
      // The acknowledgment was still pending, and can still be completed afterwards.
      expect(
        await call(hoda, 'complete_acknowledgment', found.lead, 'paper', 'DEMO paper'),
      ).toMatchObject({ ok: true });
      await db.admin(`update app.protections set state = 'expired'`);
      const later = (await deal(made.id)).parties;
      expect(later.map((p) => p.evidence)).toEqual(before.map((p) => p.evidence));
      expect(later[0]!.since).toHaveProperty('acknowledgment');
      expect((await deal(made.id)).stage).toBe('preliminary');
    });

    it('is seen by those who may, and changed by whoever holds deal.manage there', async () => {
      const { slugs } = await halls();
      const found = await client(slugs.hall!);
      const made = await open(found.agreement);
      expect(await deal(made.id, hoda)).toMatchObject({ ok: true, can: { end: false } });
      expect((await move(made.id, hoda)).code).toBe('FORBIDDEN');
      expect((await deal(made.id, amr)).code).toBe('FORBIDDEN');
      expect((await call(amr, 'list_deals')).code).toBe('FORBIDDEN');
      const elsewhere = await db.staff('+201000000952', 'sales');
      await db.areas(elsewhere, 'nasr-city');
      expect((await deal(made.id, as(elsewhere))).code).toBe('NOT_FOUND');
      const list = await call<{ ok: boolean; deals: { id: string }[] }>(
        hoda,
        'list_deals',
        true,
        false,
        1,
        100,
      );
      expect(list.deals.map((d) => d.id)).toContain(made.id);
      expect(await call(sara, 'lead_deals', found.lead)).toMatchObject({
        ok: true,
        canRecord: false,
        agreements: [{ dealId: made.id, canOpenDeal: false }],
      });
    });

    it('keeps a listing held while another deal holds one of its parts', async () => {
      const { id, slugs } = await halls([], true);
      const a = await client(slugs.hallA!);
      const b = await client(slugs.hall!);
      const first = await open(a.agreement);
      expect(await open(b.agreement)).toMatchObject({ ok: true });
      expect(await end(first.id)).toMatchObject({ ok: true });
      const now = Object.fromEntries((await listings(id)).map((l) => [l.slug, l.state]));
      expect(now).toEqual({
        [slugs.whole!]: 'reserved',
        [slugs.hallA!]: 'paused',
        [slugs.hall!]: 'reserved',
      });
    });

    it('BR-20, BR-51: shows what happened after the deal beside what was held', async () => {
      const { id, slugs } = await halls();
      const scan = await paper(noha, id, 'owner_agreement');
      expect(
        await call(noha, 'record_paper_agreement', id, 'rent', scan.id, '1', '2031-01-01', false),
      ).toMatchObject({ ok: true });
      const { data } = await ask(slugs.hall!, { priorKnowledge: 'DEMO I saw it before' });
      const lead = await leadOf(data.phone);
      const made = await call(sara, 'record_agreement', lead, agreed());
      const opened = await open(made.id);
      const before = (await deal(opened.id)).parties;
      const owner = before.find((p) => p.capacity === 'owner')!;
      const reference = owner.evidence.agreement as string;
      expect(reference).toMatch(/^AG-/);
      expect(before[0]!.since).toEqual({ priorKnowledge: 'pending' });

      const [agreement] = await db.admin<{ id: string }>(
        `select id from app.agreements where ref_no = $1`,
        [reference],
      );
      expect(
        await call(noha, 'end_agreement', id, agreement!.id, 'revoked', 'DEMO reason'),
      ).toMatchObject({ ok: true });
      // The reply to the first message still completes it.
      await replies(lead, data.phone, 'موافق');
      expect(await call(boss, 'decide_prior_knowledge', lead, true, 'DEMO')).toMatchObject({
        ok: true,
      });
      const after = (await deal(opened.id)).parties;
      expect(after.map((p) => p.evidence)).toEqual(before.map((p) => p.evidence));
      const other = await halls();
      const { data: second } = await ask(other.slugs.hall!, { priorKnowledge: 'DEMO again' });
      const refused = await leadOf(second.phone);
      expect(
        await open((await call(sara, 'record_agreement', refused, agreed())).id),
      ).toMatchObject({ ok: true });
      expect(await call(boss, 'decide_prior_knowledge', refused, false, 'DEMO')).toMatchObject({
        ok: true,
      });
      expect(after[0]!.since).toMatchObject({
        acknowledgment: expect.stringMatching(/./) as unknown,
        priorKnowledge: 'accepted',
      });
    });

    describe('contracts and completion (BR-24, BR-43, BR-59)', () => {
      const inDays = (n: number) =>
        new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      async function dealPaper(
        deal_: string,
        kind: 'contract' | 'payment_proof' | 'receipt_proof',
        who = sara,
      ) {
        const begun = await call(who, 'begin_document_upload', 'deal', deal_, kind);
        if (!begun.ok) return begun;
        const sha = crypto.randomUUID().replaceAll('-', '').repeat(2);
        await call(SERVER, 'register_document', begun.id, 'application/pdf', 10, sha);
        await call(SERVER, 'record_document_scan', begun.id, sha, 'clean', null, 'DEMO', inDays(0));
        return begun;
      }
      interface Full extends Deal {
        contracts: { id: string; no: number; value: string }[];
        confirmedBy: string | null;
        leaseUntil: string | null;
        can: Deal['can'] & { confirm: boolean; confirmBlock: string | null; terminate: boolean };
      }
      const full = (id: string, who = sara) => call<Full>(who, 'read_deal', id);
      const contract = async (id: string, change: object = {}, who = sara) => {
        const paper_ = await dealPaper(id, 'contract', who);
        if (!paper_.ok) return paper_;
        return call(who, 'add_contract_version', id, (await full(id)).version, {
          documentId: paper_.id,
          value: '5000000',
          valueReviewed: true,
          endsOn: inDays(365),
          sessionNote: null,
          ...change,
        });
      };
      const payment = async (id: string) => {
        const paper_ = await dealPaper(id, 'payment_proof');
        const version = (await full(id)).version;
        return call(sara, 'record_payment_proof', id, version, paper_.id, '1000000', inDays(0));
      };
      const confirm = async (id: string, who = hoda, version?: string) => {
        const view = await full(id, who);
        const last = version ?? view.contracts[0]?.id ?? crypto.randomUUID();
        return call(who, 'confirm_completion', id, view.version, last, crypto.randomUUID());
      };
      /** A deal in documentation with its contract and first payment. */
      async function documented(
        key: 'whole' | 'hall' | 'sale',
        offers: Parameters<typeof halls>[0] = [],
      ) {
        const made = await halls(offers);
        const sale = key === 'sale';
        const found = await client(made.slugs[key]!, sale ? { months: null } : {});
        const opened = await open(found.agreement);
        expect(await move(opened.id)).toMatchObject({ ok: true });
        expect(await contract(opened.id, sale ? { endsOn: null } : {})).toMatchObject({ ok: true });
        expect(await payment(opened.id)).toMatchObject({ ok: true });
        return { ...made, ...found, deal: opened.id };
      }
      const states = async (id: string, slugs: Record<string, string>) => {
        const all = await listings(id);
        return Object.fromEntries(
          Object.entries(slugs).map(([key, slug]) => [
            key,
            all.find((l) => l.slug === slug)!.state,
          ]),
        );
      };

      it('takes papers only in documentation, with the value read on the contract', async () => {
        const { slugs } = await halls();
        const found = await client(slugs.hall!);
        const opened = await open(found.agreement);
        expect((await dealPaper(opened.id, 'contract')).code).toBe('INVALID_TRANSITION');
        await move(opened.id);
        expect((await dealPaper(opened.id, 'contract', hoda)).code).toBe('FORBIDDEN');
        expect((await contract(opened.id, { valueReviewed: false })).code).toBe(
          'VALUE_NOT_REVIEWED',
        );
        expect((await contract(opened.id, { endsOn: null })).code).toBe('VALIDATION_FAILED');
        expect((await confirm(opened.id)).code).toBe('CONTRACT_MISSING');
        expect(await contract(opened.id)).toMatchObject({ ok: true });
        expect((await full(opened.id, hoda)).can.confirmBlock).toBe('no_payment');
        expect((await confirm(opened.id)).code).toBe('PAYMENT_PROOF_MISSING');
        // A paper whose deal was cancelled while the file was on its way is not registered.
        const late = await call(sara, 'begin_document_upload', 'deal', opened.id, 'contract');
        expect(await end(opened.id)).toMatchObject({ ok: true });
        const sha = 'a'.repeat(64);
        expect(
          (await call(SERVER, 'register_document', late.id, 'application/pdf', 10, sha)).code,
        ).toBe('INVALID_TRANSITION');
      });

      it('D-15: is confirmed by someone who never ran the deal, on the contract they saw', async () => {
        const made = await documented('hall');
        const first = (await full(made.deal)).contracts[0]!.id;
        expect((await confirm(made.deal, sara)).code).toBe('FORBIDDEN');
        expect(await contract(made.deal, { value: '6000000' })).toMatchObject({ ok: true });
        expect((await confirm(made.deal, hoda, first)).code).toBe('CONTRACT_CHANGED');
        // A manager who runs it, and then hands it on, still cannot confirm it.
        const manager = await staffId(noha);
        await db.admin(`update app.deals set owner_id = $2 where id = $1`, [made.deal, manager]);
        await db.admin(
          `insert into app.deal_stage_events (deal_id, from_stage, to_stage, actor_id, owner_id)
         values ($1, 'documentation', 'documentation', $2, $2)`,
          [made.deal, manager],
        );
        expect((await confirm(made.deal, noha)).code).toBe('TWO_PERSON_RULE');
        await db.admin(`update app.deals set owner_id = $2 where id = $1`, [
          made.deal,
          await staffId(sara),
        ]);
        expect((await confirm(made.deal, noha)).code).toBe('TWO_PERSON_RULE');
        // D-78: nor can whoever checked a value, or is credited on the deal.
        const credit = (to: string | null) =>
          db.admin(`update app.deal_parties set closer_staff_id = $2 where deal_id = $1`, [
            made.deal,
            to,
          ]);
        await credit(await staffId(ramy));
        expect((await full(made.deal, ramy)).can.confirmBlock).toBe('credited');
        expect((await confirm(made.deal, ramy)).code).toBe('TWO_PERSON_RULE');
        await credit(null);
        expect((await full(made.deal, ramy)).can).toMatchObject({ confirm: true });
        expect(await confirm(made.deal, ramy)).toMatchObject({ ok: true });
        expect((await end(made.deal)).code).toBe('INVALID_TRANSITION');
        // D-81: the request is won.
        const lead = await db.admin(
          `select l.stage, l.close_reason from app.leads l join app.deals d on d.lead_id = l.id
           where d.id = $1`,
          [made.deal],
        );
        expect(lead).toEqual([{ stage: 'closed', close_reason: 'won' }]);
      });

      it('D-78: is not confirmed by whoever checked the value on the contract', async () => {
        const made = await documented('hall');
        expect(await contract(made.deal, {}, noha)).toMatchObject({ ok: true });
        expect((await full(made.deal, noha)).can.confirmBlock).toBe('reviewed_value');
        expect((await confirm(made.deal, noha)).code).toBe('TWO_PERSON_RULE');
      });

      it('BR-59: keeps a lease held until its end, then frees it with no one doing anything', async () => {
        const made = await documented('hall');
        expect(await confirm(made.deal)).toMatchObject({ ok: true });
        const view = await full(made.deal);
        expect(view).toMatchObject({ stage: 'completed', leaseUntil: inDays(365) });
        expect(await states(made.id, made.slugs)).toEqual({ hall: 'rented', whole: 'reserved' });
        // BR-43: a later version moves the end.
        expect(await contract(made.deal, { endsOn: inDays(30) })).toMatchObject({ ok: true });
        expect((await full(made.deal)).leaseUntil).toBe(inDays(30));
        // The offer still has its listing while the tenant is there.
        const scope = (await read(made.id)).scopes.find((s) => !s.whole)!.id;
        expect((await call(noha, 'create_listing', made.id, scope)).code).toBe('LISTING_EXISTS');

        await db.admin(
          `update app.scope_locks set expires_on = current_date - 2 where deal_id = $1`,
          [made.deal],
        );
        expect((await call<number>(SERVER, 'sweep_locks')) as unknown).toBeGreaterThan(0);
        expect(await states(made.id, made.slugs)).toEqual({ hall: 'paused', whole: 'paused' });
        expect((await contract(made.deal)).code).toBe('INVALID_TRANSITION');
      });

      it('records an early end of a lease, and frees the parts after that day', async () => {
        const made = await documented('whole');
        await confirm(made.deal);
        const early = async (on: string) =>
          call(
            sara,
            'end_lease_early',
            made.deal,
            (await full(made.deal)).version,
            on,
            'DEMO left',
          );
        expect((await early(inDays(400))).code).toBe('VALIDATION_FAILED');
        expect(await early(inDays(-2))).toMatchObject({ ok: true });
        expect(await states(made.id, made.slugs)).toEqual({ whole: 'paused', hall: 'paused' });
        expect((await full(made.deal)).can.terminate).toBe(false);
        expect((await early(inDays(-3))).code).toBe('INVALID_TRANSITION');
      });

      it('BR-41, BR-59: closes a sold property to every change', async () => {
        const made = await documented('sale', [{ operation: 'sale', price: '900000000' }]);
        expect(await confirm(made.deal)).toMatchObject({ ok: true });
        expect(await states(made.id, made.slugs)).toEqual({
          sale: 'sold',
          whole: 'expired',
          hall: 'expired',
        });
        const property = await read(made.id);
        expect(property.sold).toBe(true);
        const scope = property.scopes[0]!.id;
        expect((await call(mona, 'reopen_property', made.id, property.version, 'DEMO')).code).toBe(
          'PROPERTY_SOLD',
        );
        expect((await call(noha, 'set_scope_price', made.id, scope, '1')).code).toBe(
          'PROPERTY_SOLD',
        );
        expect((await call(noha, 'create_listing', made.id, scope)).code).toBe('PROPERTY_SOLD');
        expect(
          (await call(noha, 'record_owner_answer', made.id, 'sale', 'verbal', 'DEMO call')).code,
        ).toBe('PROPERTY_SOLD');
        expect((await paper(noha, made.id)).code).toBe('PROPERTY_SOLD');
        const sold = (await listings(made.id)).find((l) => l.slug === made.slugs.sale)!.id;
        for (const [command, ...args] of [
          ['publish_listing', 1, true],
          ['pause_listing'],
          ['set_listing_price', '1'],
          ['confirm_listing'],
        ] as const) {
          expect((await call(noha, command, sold, ...args)).code, command).toBe('PROPERTY_SOLD');
        }
        // A new version of the sale contract is still recorded.
        expect(await contract(made.deal, { endsOn: null })).toMatchObject({ ok: true });
      });

      interface Commission {
        capacity: string;
        state: string | null;
        reason: string | null;
        line: {
          net: string | null;
          vat: string | null;
          gross: string | null;
          rate: string;
          history: { cause: string; state: string }[];
        } | null;
      }
      const commission = async (id: string, who = sara) =>
        (await call<{ commission: Commission[] }>(who, 'read_deal', id)).commission;
      /** `client:expected:12500000`, or `owner:-:no_agreement`. */
      const lines = async (id: string) =>
        (await commission(id)).map((c) =>
          c.state ? `${c.capacity}:${c.state}:${c.line!.net}` : `${c.capacity}:-:${c.reason}`,
        );
      /** An owner agreement in force, as the consent flow would leave it. */
      async function agreementFor(property: string, operation: 'sale' | 'rent', rate: string) {
        await db.admin(
          `insert into app.agreements (property_id, operation, owner_phone, rate, ends_at, document_id)
         select $1, $2, app.owner_phone($1), $3, now() + interval '1 year',
           (select id from app.documents where property_id = $1 limit 1)`,
          [property, operation, rate],
        );
      }
      const agreements = (property: string) =>
        db.admin<{ id: string }>(`select id from app.agreements where property_id = $1`, [
          property,
        ]);
      const acknowledge = async (lead: string) =>
        call(hoda, 'complete_acknowledgment', lead, 'paper', 'DEMO signed paper');
      const SALE = { operation: 'sale', price: '900000000' } as const;
      /** A sale agreed with a client whose acknowledgment is complete, or still pending. */
      async function sale({ ack = true, owner = true } = {}) {
        const made = await halls([SALE]);
        if (owner) await agreementFor(made.id, 'sale', '0.0125');
        const found = await client(made.slugs.sale!, { months: null });
        if (ack) await acknowledge(found.lead);
        const opened = await open(found.agreement);
        await move(opened.id);
        return { ...made, ...found, deal: opened.id };
      }
      const sign = (deal_: string, value = '5000000000') =>
        contract(deal_, { endsOn: null, value });

      it('BR-39, BR-43: makes a line only from evidence, and amounts only from the contract', async () => {
        const made = await sale();
        expect(await lines(made.deal)).toEqual(['client:expected:null', 'owner:expected:null']);
        await sign(made.deal);
        // T2: 1.25% of 50,000,000 pounds on each.
        expect(await lines(made.deal)).toEqual([
          'client:expected:62500000',
          'owner:expected:62500000',
        ]);
        const client_ = (await commission(made.deal))[0]!.line!;
        expect(client_.gross).toBe(String(Number(client_.net) + Number(client_.vat)));
        // T11: a new version recalculates, and keeps what was there before.
        await sign(made.deal, '4500000000');
        expect(await lines(made.deal)).toEqual([
          'client:expected:56250000',
          'owner:expected:56250000',
        ]);
        expect((await commission(made.deal))[0]!.line!.history.map((h) => h.cause)).toEqual([
          'contract_versions',
          'contract_versions',
          'deal_parties',
        ]);
        // Amounts are for those who may read commission.
        expect((await commission(made.deal, hoda)).map((c) => [c.state, c.line])).toEqual([
          ['expected', null],
          ['expected', null],
        ]);
      });

      it('T1, T5, S3: follows the acknowledgment, also after completion', async () => {
        const made = await sale({ ack: false });
        await sign(made.deal);
        expect(await lines(made.deal)).toEqual([
          'client:-:no_proof',
          'owner:-:client_not_from_madar',
        ]);
        await payment(made.deal);
        expect(await confirm(made.deal)).toMatchObject({ ok: true });
        expect(await acknowledge(made.lead)).toMatchObject({ ok: true });
        expect(await lines(made.deal)).toEqual([
          'client:awaiting_approval:62500000',
          'owner:awaiting_approval:62500000',
        ]);
      });

      it('T1, BR-51: owes nothing for a client who already knew the property', async () => {
        const made = await sale();
        await sign(made.deal);
        await db.admin(
          `insert into app.prior_knowledge_claims (lead_id, statement) values ($1, 'DEMO knew it')`,
          [made.lead],
        );
        expect(
          await call(boss, 'decide_prior_knowledge', made.lead, true, 'DEMO proven'),
        ).toMatchObject({
          ok: true,
        });
        expect((await commission(made.deal)).map((c) => [c.state, c.reason])).toEqual([
          ['cancelled', 'prior_knowledge'],
          ['cancelled', 'client_not_from_madar'],
        ]);
      });

      it('D-01, BR-71, T12: keeps a withdrawn agreement, and cancels a void one, after a sale', async () => {
        const made = await sale();
        await sign(made.deal);
        await payment(made.deal);
        await confirm(made.deal);
        const [agreement_] = await agreements(made.id);
        const end = (kind: string, who: Caller) =>
          call(who, 'end_agreement', made.id, agreement_!.id, kind, 'DEMO reason');
        // The record of a sold property is closed, and only a void consent can still be said.
        expect((await end('revoked', noha)).code).toBe('PROPERTY_SOLD');
        await db.admin(`update app.agreements set state = 'revoked' where id = $1`, [
          agreement_!.id,
        ]);
        expect((await lines(made.deal))[1]).toBe('owner:awaiting_approval:62500000');
        expect(await end('voided', boss)).toMatchObject({ ok: true });
        expect(await lines(made.deal)).toEqual([
          'client:awaiting_approval:62500000',
          'owner:cancelled:62500000',
        ]);
      });

      it('T3, BR-10, D-85: a broker owes a sale fee once their terms are accepted', async () => {
        const made = await halls([SALE]);
        await db.admin(
          `update app.properties set source = 'broker', source_staff_id = null where id = $1`,
          [made.id],
        );
        const [representation] = await db.admin<{ id: string }>(
          `insert into app.representations (property_id, broker_contact_id, broker_name, registration_no,
             phone, state, body, message_id, staff_id)
           select $1, app.contact_for('+201000000990', 'DEMO Broker'), 'DEMO Broker', 'DEMO-1',
             app.owner_phone($1), 'confirmed', 'DEMO', (select id from app.messages limit 1), $2
           returning id`,
          [made.id, await staffId(noha)],
        );
        const [account] = await db.admin<{ sub: string }>(
          `with c as (select id from app.contacts where phone_e164 = '+201000000990'),
           a as (insert into app.accounts (contact_id, kind, auth_user_id)
             select id, 'external', gen_random_uuid() from c returning id, auth_user_id),
           g as (insert into app.account_roles (account_id, role) select id, 'broker' from a),
           r as (insert into app.verification_requests (account_id, subject, claimed_name,
               registration_no) select id, 'broker', 'DEMO Broker', 'DEMO-1' from a returning id),
           d as (insert into app.verification_decisions (request_id, verdict, expires_on,
               decided_by) select r.id, 'approved', '2030-01-01', $1 from r)
           select auth_user_id as sub from a`,
          [await staffId(noha)],
        );
        const found = await client(made.slugs.sale!, { months: null });
        await acknowledge(found.lead);
        const opened = await open(found.agreement);
        await move(opened.id);
        await sign(opened.id);
        expect(await lines(opened.id)).toContain('broker:-:no_terms');
        expect(
          await call(hoda, 'release_to_owner', found.lead, 'company', 'DEMO packaging'),
        ).toMatchObject({ ok: true });
        // BR-36: the interest and the deal, and nothing of the client, the owner or the money.
        const theirs = await call<{ ok: boolean; requests: object[]; deals: object[] } & Result>(
          { role: 'authenticated', sub: account!.sub, aal: 'aal1' },
          'broker_portal',
        );
        expect(theirs.requests).toMatchObject([
          { clientType: 'company', activity: 'DEMO packaging' },
        ]);
        expect(theirs.deals).toMatchObject([{ operation: 'sale', stage: 'documentation' }]);
        const [owner_] = await db.admin<{ phone: string }>(`select app.owner_phone($1) as phone`, [
          made.id,
        ]);
        for (const hidden of [
          found.phone,
          'DEMO Client',
          '5000000000',
          owner_!.phone,
          'DEMO Owner',
        ]) {
          expect(JSON.stringify(theirs)).not.toContain(hidden);
        }
        await db.admin(
          `insert into app.broker_terms (representation_id, rate, accepted_by, accepted_at, evidence, staff_id)
           values ($1, 0.0025, 'DEMO Broker', now(), 'DEMO message', $2)`,
          [representation!.id, await staffId(noha)],
        );
        // 0.25% of 50,000,000 pounds.
        expect(await lines(opened.id)).toContain('broker:expected:12500000');
        await db.admin(
          `update app.broker_terms set state = 'withdrawn' where representation_id = $1`,
          [representation!.id],
        );
        expect(await lines(opened.id)).toContain('broker:expected:12500000');
      });

      it('D-02: takes a rate only from an acknowledgment of the same operation', async () => {
        for (const [operation, expected] of [
          ['sale', 'client:expected:62500000'],
          ['rent', 'client:-:no_rate_seen'],
        ] as const) {
          const made = await sale({ ack: false });
          await sign(made.deal);
          // Proven by a protection that came from an earlier request about the same property.
          const earlier = crypto.randomUUID();
          await db.admin(
            `insert into app.leads (id, contact_id, listing_id, property_id, area_id, given_name, source, stage,
               close_reason)
             select $1, contact_id, listing_id, property_id, area_id, given_name, source, 'closed', 'other'
             from app.leads where id = $2`,
            [earlier, made.lead],
          );
          await db.admin(
            `with sent as (insert into app.acknowledgments (lead_id, state, body, shown, phone)
               select $1, 'pending', body, shown || jsonb_build_object('operation', $3::text,
                 'rate', '0.0125'), phone from app.acknowledgments where lead_id = $2 limit 1
               returning *)
             insert into app.acknowledgments (lead_id, state, pending_id, body, shown, phone, method)
             select lead_id, 'completed', id, body, shown, phone, 'paper' from sent`,
            [earlier, made.lead, operation],
          );
          await db.admin(
            `update app.protections set lead_id = $1, state = 'active'
               where property_id = $2 and state in ('provisional', 'active')`,
            [earlier, made.id],
          );
          await db.admin(
            `update app.deal_parties p set evidence = jsonb_build_object('protection',
               jsonb_build_object('startsAt', r.starts_at, 'endsAt', r.ends_at))
             from app.protections r where p.deal_id = $1 and p.capacity = 'client'
               and r.property_id = $2 and r.contact_id = p.contact_id`,
            [made.deal, made.id],
          );
          await db.admin(`select app.recalculate_deal($1, 'test')`, [made.deal]);
          expect((await lines(made.deal))[0], operation).toBe(expected);
          // The protection alone still shows that Madar brought the client, so the owner owes.
          expect((await lines(made.deal))[1]).toBe('owner:expected:62500000');
        }
      });

      it('AT-53, D-86: adds VAT from the first later policy, on top or inside', async () => {
        // The last one is left in force for the tests that follow.
        for (const mode of ['included', 'added'] as const) {
          const made = await sale();
          const [pinned] = await db.admin<{ id: string }>(
            `insert into app.policy_versions (version_no, values, effective_at, reason)
             select max(version_no) + 1, (select values - 'vat_rate' - 'vat_mode' from app.current_policy()),
               now(), 'DEMO no tax' from app.policy_versions returning id`,
          );
          await db.admin(`update app.deals set policy_version_id = $2 where id = $1`, [
            made.deal,
            pinned!.id,
          ]);
          await sign(made.deal);
          const before = (await commission(made.deal))[0]!.line!;
          expect(before).toMatchObject({ net: '62500000', vat: null, gross: null });
          await db.admin(
            `insert into app.policy_versions (version_no, values, effective_at, reason)
             select max(version_no) + 1, (select values || jsonb_build_object('vat_rate', '0.14', 'vat_mode',
               $1::text) from app.current_policy()), now(), 'DEMO tax' from app.policy_versions`,
            [mode],
          );
          const after = (await commission(made.deal))[0]!.line!;
          expect(after).toMatchObject(
            mode === 'added'
              ? { net: '62500000', vat: '8750000', gross: '71250000' }
              : { net: '54824561', vat: '7675439', gross: '62500000' },
          );
        }
      });

      it('T14, D-02, S4: a lease owes months of its rent, at the rate each party agreed to', async () => {
        const made = await halls();
        await agreementFor(made.id, 'rent', '1');
        const found = await client(made.slugs.hall!);
        await acknowledge(found.lead);
        const opened = await open(found.agreement);
        await move(opened.id);
        await contract(opened.id, { value: '4000000' });
        // A quarter of a month from the client's acknowledgment; a month from the owner's paper.
        expect(await lines(opened.id)).toEqual([
          'client:expected:1000000',
          'owner:expected:4000000',
        ]);
        expect(await end(opened.id)).toMatchObject({ ok: true });
        expect((await commission(opened.id)).map((c) => [c.state, c.reason])).toEqual([
          ['cancelled', 'deal_ended'],
          ['cancelled', 'deal_ended'],
        ]);
      });

      describe('approval, receipts and settlement (BR-11, BR-52, BR-55, BR-56; D-03)', () => {
        let fin: Caller, fin2: Caller;
        beforeAll(async () => {
          fin = as(await db.staff('+201000000961', 'finance'));
          fin2 = as(await db.staff('+201000000962', 'finance'));
        });
        interface Line {
          id: string;
          version: number;
          gross: string;
          collected: string;
          contractVersionId: string;
          needsSettlement: boolean;
          receipts: { id: string; kind: string }[];
          requests: { id: string; kind: string; amount: string }[];
          can: {
            approve: boolean;
            approveBlock: string | null;
            receipt: boolean;
            settle: string[];
          };
        }
        const read_ = async (deal_: string, who = fin, n = 0) => {
          const c = (await commission(deal_, who))[n]!;
          return { ...(c.line as unknown as Line), state: c.state };
        };
        const approve = async (
          deal_: string,
          { who = fin, n = 0, session = true, clause = true, key = crypto.randomUUID() } = {},
        ) => {
          const l = await read_(deal_, fin, n);
          return call(
            who,
            'approve_line',
            l.id,
            l.version,
            l.contractVersionId,
            session,
            clause,
            key,
          );
        };
        const receipt = async (
          deal_: string,
          amount: string,
          { who = fin, change = {}, key = crypto.randomUUID() } = {},
        ) => {
          const l = await read_(deal_);
          const paper_ = await dealPaper(deal_, 'receipt_proof', fin);
          return call(
            who,
            'record_receipt',
            l.id,
            {
              contractVersionId: l.contractVersionId,
              amount,
              paidOn: inDays(0),
              method: 'DEMO bank transfer',
              invoiceNo: 'DEMO-INV-1',
              documentId: paper_.id,
              ...change,
            },
            key,
          );
        };
        const settle = async (deal_: string, decision: string, who = boss) => {
          const l = await read_(deal_);
          return call(
            who,
            'settle_line',
            l.id,
            l.version,
            decision,
            'DEMO decision',
            crypto.randomUUID(),
          );
        };
        const decide = async (deal_: string, who: Caller, ok = true) =>
          call(
            who,
            'decide_money_back',
            (await read_(deal_)).requests[0]!.id,
            ok,
            crypto.randomUUID(),
          );
        /** A completed sale: two lines of 625,000 pounds and 14% VAT, awaiting approval. */
        async function completed() {
          const made = await sale();
          await sign(made.deal);
          await payment(made.deal);
          expect(await confirm(made.deal)).toMatchObject({ ok: true });
          return made;
        }

        it('T8 to T10, S5, S7, AT-52: is approved by finance, with both confirmations', async () => {
          const made = await completed();
          expect((await approve(made.deal, { who: sara })).code).toBe('FORBIDDEN');
          expect((await approve(made.deal, { who: hoda })).code).toBe('FORBIDDEN');
          expect((await approve(made.deal, { who: boss })).code).toBe('FINANCE_AVAILABLE');
          expect((await approve(made.deal, { session: false })).code).toBe('CONFIRMATIONS_MISSING');
          expect((await approve(made.deal, { clause: false })).code).toBe('CONFIRMATIONS_MISSING');
          const old = await read_(made.deal);
          await sign(made.deal);
          expect(
            (
              await call(
                fin,
                'approve_line',
                old.id,
                old.version,
                old.contractVersionId,
                true,
                true,
                crypto.randomUUID(),
              )
            ).code,
          ).toBe('CONTRACT_CHANGED');
          const key = crypto.randomUUID();
          const before = await read_(made.deal);
          const args = [before.id, before.version, before.contractVersionId, true, true, key];
          expect(await call(fin, 'approve_line', ...args)).toMatchObject({ ok: true });
          // CC-07, CC-09: the same key has one effect, and another approval is refused.
          expect(await call(fin, 'approve_line', ...args)).toMatchObject({ ok: true });
          expect((await approve(made.deal)).code).toBe('LINE_NOT_READY');
          expect(
            await db.admin(`select kind from app.commission_events where line_id = $1`, [
              before.id,
            ]),
          ).toEqual([{ kind: 'approved' }]);
          expect((await read_(made.deal)).state).toBe('due');
          // Working the deal out again without a change keeps the approval.
          await db.admin(`select app.recalculate_deal($1, 'test')`, [made.deal]);
          expect((await read_(made.deal)).state).toBe('due');
          // BR-43, T11: a new version drops it.
          await sign(made.deal, '4500000000');
          expect((await read_(made.deal)).state).toBe('awaiting_approval');
          expect(
            await db.admin(
              `select kind from app.commission_events where line_id = $1 order by id`,
              [before.id],
            ),
          ).toEqual([{ kind: 'approved' }, { kind: 'dropped' }]);
        });

        it('D-17: waits for a claim of prior knowledge, for every line of the deal', async () => {
          const made = await completed();
          await db.admin(
            `insert into app.prior_knowledge_claims (lead_id, statement) values ($1, 'DEMO knew it')`,
            [made.lead],
          );
          for (const n of [0, 1]) {
            expect((await approve(made.deal, { n })).code).toBe('PRIOR_KNOWLEDGE_OPEN');
          }
          await call(boss, 'decide_prior_knowledge', made.lead, false, 'DEMO not proven');
          expect(await approve(made.deal)).toMatchObject({ ok: true });
        });

        it('BR-52, D-78: top management approves only when no finance person is free to', async () => {
          const made = await completed();
          const uploaded = (who: Caller | null) =>
            db.admin(`update app.deal_parties set closer_staff_id = $2 where deal_id = $1`, [
              made.deal,
              who ? staff_[who === fin ? 0 : who === fin2 ? 1 : 2] : null,
            ]);
          const staff_ = [await staffId(fin), await staffId(fin2), await staffId(boss)];
          // With the second one gone, the first is the only finance person.
          await db.admin(`delete from app.staff_roles where staff_id = $1`, [staff_[1]]);
          await uploaded(fin);
          expect((await approve(made.deal)).code).toBe('TWO_PERSON_RULE');
          expect((await read_(made.deal, boss)).can.approve).toBe(true);
          await uploaded(boss);
          expect((await approve(made.deal, { who: boss })).code).toBe('TWO_PERSON_RULE');
          await uploaded(fin);
          expect(await approve(made.deal, { who: boss })).toMatchObject({ ok: true });
          await db.admin(`insert into app.staff_roles values ($1, 'finance')`, [staff_[1]]);
        });

        it('T13, T17, S11, AT-45, AT-54, BR-55: takes money up to the gross, with an invoice', async () => {
          const made = await completed();
          expect((await receipt(made.deal, '100')).code).toBe('LINE_NOT_READY');
          await approve(made.deal);
          const gross = Number((await read_(made.deal)).gross);
          expect(gross).toBe(71_250_000);
          expect((await receipt(made.deal, '100', { who: sara })).code).toBe('FORBIDDEN');
          expect((await receipt(made.deal, '0')).code).toBe('AMOUNT_OUT_OF_RANGE');
          expect((await receipt(made.deal, String(gross + 1))).code).toBe('AMOUNT_OUT_OF_RANGE');
          expect((await receipt(made.deal, '100', { change: { invoiceNo: ' ' } })).code).toBe(
            'VALIDATION_FAILED',
          );
          expect(
            (
              await receipt(made.deal, '100', {
                change: { contractVersionId: crypto.randomUUID() },
              })
            ).code,
          ).toBe('CONTRACT_CHANGED');
          // T17: one pound leaves the gross less one pound.
          expect(await receipt(made.deal, '100')).toMatchObject({ ok: true });
          expect(await read_(made.deal)).toMatchObject({
            state: 'partly_collected',
            collected: '100',
          });
          expect((await receipt(made.deal, String(gross))).code).toBe('AMOUNT_OUT_OF_RANGE');
          expect(await receipt(made.deal, String(gross - 100))).toMatchObject({ ok: true });
          expect((await read_(made.deal)).state).toBe('collected');
          expect((await receipt(made.deal, '1')).code).toBe('LINE_NOT_READY');
          // Nothing of it can be edited or removed.
          await expect(db.admin(`delete from app.receipts`)).rejects.toThrow();
        });

        it('AT-56, S9, CC-07: money goes back only when a second person agrees', async () => {
          const made = await completed();
          await approve(made.deal);
          await receipt(made.deal, '1000');
          const paid = (await read_(made.deal)).receipts[0]!.id;
          const ask_ = (who: Caller) => call(who, 'request_reversal', paid, 'DEMO wrong amount');
          expect((await ask_(sara)).code).toBe('FORBIDDEN');
          expect(await ask_(fin2)).toMatchObject({ ok: true });
          expect((await ask_(fin)).code).toBe('REQUEST_OPEN');
          expect((await read_(made.deal)).collected).toBe('1000');
          // Neither the one who asked nor the one who recorded the receipt.
          expect((await decide(made.deal, fin2)).code).toBe('TWO_PERSON_RULE');
          expect((await decide(made.deal, fin)).code).toBe('TWO_PERSON_RULE');
          expect(await decide(made.deal, boss, false)).toMatchObject({ ok: true });
          expect((await read_(made.deal)).collected).toBe('1000');
          expect(await ask_(fin2)).toMatchObject({ ok: true });
          expect(await decide(made.deal, boss)).toMatchObject({ ok: true });
          const after = await read_(made.deal);
          expect(after).toMatchObject({ state: 'due', collected: '0' });
          expect(after.receipts.map((r) => r.kind)).toEqual(['receipt', 'reversal']);
          expect((await ask_(fin)).code).toBe('ALREADY_REVERSED');
        });

        it('AT-43, D-03: freezes a line with money until top management decides', async () => {
          const made = await completed();
          await approve(made.deal);
          await approve(made.deal, { n: 1 });
          await receipt(made.deal, '1000');
          expect((await read_(made.deal)).can.settle).toEqual([]);
          await sign(made.deal, '4500000000');
          const frozen = await read_(made.deal, boss);
          expect(frozen).toMatchObject({
            state: 'partly_collected',
            gross: '71250000',
            needsSettlement: true,
            can: { settle: ['keep', 'collect', 'cancel'] },
          });
          // The other line has no money on it, so it follows the contract.
          expect((await read_(made.deal, fin, 1)).state).toBe('awaiting_approval');
          expect((await receipt(made.deal, '1000')).code).toBe('SETTLEMENT_NEEDED');
          expect((await settle(made.deal, 'keep', fin)).code).toBe('FORBIDDEN');
          expect((await settle(made.deal, 'refund')).code).toBe('VALIDATION_FAILED');
          expect(await settle(made.deal, 'keep')).toMatchObject({ ok: true });
          await db.admin(`select app.recalculate_deal($1, 'test')`, [made.deal]);
          expect(await read_(made.deal)).toMatchObject({
            gross: '71250000',
            needsSettlement: false,
          });
          // A further change asks again. Collecting the new amount needs a new approval.
          await sign(made.deal, '6000000000');
          expect(await settle(made.deal, 'collect')).toMatchObject({ ok: true });
          expect(await read_(made.deal)).toMatchObject({
            state: 'awaiting_approval',
            gross: '85500000',
            collected: '1000',
          });
          // Collecting a new amount dropped the approval, and says so.
          expect(
            await db.admin(
              `select count(*)::int as n from app.commission_events where kind = 'dropped'
                 and line_id = $1`,
              [(await read_(made.deal)).id],
            ),
          ).toEqual([{ n: 1 }]);
          expect(await approve(made.deal)).toMatchObject({ ok: true });
          expect((await read_(made.deal)).state).toBe('partly_collected');
        });

        it('D-03, BR-56: refunds the difference through a second person', async () => {
          const made = await completed();
          await approve(made.deal);
          await receipt(made.deal, '71250000');
          await sign(made.deal, '4500000000');
          expect((await read_(made.deal, boss)).can.settle).toEqual(['keep', 'refund', 'cancel']);
          expect(await settle(made.deal, 'refund')).toMatchObject({ ok: true });
          const waiting = await read_(made.deal);
          expect(waiting).toMatchObject({ gross: '64125000', collected: '71250000' });
          expect(waiting.requests).toMatchObject([{ kind: 'refund', amount: '7125000' }]);
          expect((await decide(made.deal, boss)).code).toBe('TWO_PERSON_RULE');
          expect((await decide(made.deal, fin, false)).code).toBe('VALIDATION_FAILED');
          expect(await decide(made.deal, fin)).toMatchObject({ ok: true });
          expect(await read_(made.deal)).toMatchObject({
            state: 'collected',
            collected: '64125000',
          });
          const events = () =>
            db.admin<{ kind: string }>(
              `select e.kind from app.commission_events e join app.commission_lines l on l.id = e.line_id
               where l.deal_id = $1 order by e.id`,
              [made.deal],
            );
          // The approval still stands after a refund.
          expect((await events()).map((e) => e.kind)).toEqual(['approved']);
        });

        it('D-03: decides only on figures that are still current', async () => {
          const made = await completed();
          await approve(made.deal);
          await receipt(made.deal, '1000');
          await sign(made.deal, '4500000000');
          const seen = await read_(made.deal, boss);
          await sign(made.deal, '6000000000');
          expect(
            (
              await call(
                boss,
                'settle_line',
                seen.id,
                seen.version,
                'collect',
                'DEMO decision',
                crypto.randomUUID(),
              )
            ).code,
          ).toBe('STALE_VERSION');
        });

        it('D-03: a waiting refund is not emptied by a reversal, asked before or after', async () => {
          for (const order of ['before', 'after'] as const) {
            const made = await completed();
            await approve(made.deal);
            await receipt(made.deal, '1000');
            const paid = (await read_(made.deal)).receipts[0]!.id;
            const ask_ = () => call(fin2, 'request_reversal', paid, 'DEMO wrong amount');
            await sign(made.deal, '4500000000');
            if (order === 'before') await ask_();
            expect(await settle(made.deal, 'cancel')).toMatchObject({ ok: true });
            if (order === 'after') await ask_();
            const waiting = (await read_(made.deal)).requests;
            const of = (kind: string) => waiting.find((r) => r.kind === kind)!.id;
            const say = (id: string, ok: boolean) =>
              call(boss, 'decide_money_back', id, ok, crypto.randomUUID());
            // The refund was decided by top management, so finance carries it out.
            expect((await say(of('reversal'), true)).code, order).toBe('AMOUNT_OUT_OF_RANGE');
            expect(await say(of('reversal'), false)).toMatchObject({ ok: true });
            expect(
              await call(fin, 'decide_money_back', of('refund'), true, crypto.randomUUID()),
            ).toMatchObject({ ok: true });
            expect((await read_(made.deal)).collected).toBe('0');
          }
        });

        it('keeps a proof of money from those who do not read commission', async () => {
          const made = await completed();
          await approve(made.deal);
          await receipt(made.deal, '1000');
          const [proof_] = await db.admin<{ document_id: string }>(
            `select r.document_id from app.receipts r join app.commission_lines l on l.id = r.line_id
             where l.deal_id = $1 and r.kind = 'receipt'`,
            [made.deal],
          );
          expect((await call(hoda, 'open_document', proof_!.document_id)).code).toBe('NOT_FOUND');
          expect((await call(fin, 'open_document', proof_!.document_id)).ok).toBe(true);
        });

        it('D-03: a cancelled line stays cancelled, and its money is given back', async () => {
          const made = await completed();
          await approve(made.deal);
          await receipt(made.deal, '1000');
          await sign(made.deal, '4500000000');
          expect(await settle(made.deal, 'cancel')).toMatchObject({ ok: true });
          await sign(made.deal, '5000000000');
          expect(await read_(made.deal)).toMatchObject({
            state: 'cancelled',
            needsSettlement: false,
          });
          expect(await decide(made.deal, fin)).toMatchObject({ ok: true });
          expect(await read_(made.deal)).toMatchObject({ state: 'cancelled', collected: '0' });
        });

        it('BR-71: a later agreement does not price a line that already has one', async () => {
          const made = await sale({ owner: false });
          await sign(made.deal);
          await agreementFor(made.id, 'sale', '0.0125');
          expect((await lines(made.deal))[1]).toBe('owner:expected:62500000');
          await db.admin(`update app.agreements set state = 'revoked' where property_id = $1`, [
            made.id,
          ]);
          await agreementFor(made.id, 'sale', '0.02');
          await db.admin(`select app.recalculate_deal($1, 'test')`, [made.deal]);
          expect((await lines(made.deal))[1]).toBe('owner:expected:62500000');
        });

        it('lists the lines by what they wait for, to those who read commission', async () => {
          const tab = (name: string, who = fin) =>
            call<Result & { total: number; lines: { state: string }[] }>(
              who,
              'list_commissions',
              name,
              1,
            );
          const waiting = await tab('approval');
          expect(waiting.total).toBeGreaterThan(0);
          expect(waiting.lines.every((l) => l.state === 'awaiting_approval')).toBe(true);
          expect((await tab('collection')).ok).toBe(true);
          expect((await tab('all', hoda)).code).toBe('FORBIDDEN');
        });

        describe('economics, the sales dashboard and incentive data (specification 1.3, D-12)', () => {
          interface Economics extends Result {
            revenue: string | null;
            collected: string;
            costTotal: string;
            contribution: string | null;
            costs: { id: string; reversal: boolean; canReverse: boolean }[];
          }
          interface Report extends Result {
            mine: boolean;
            people: { name: string; deals: number; open: number }[];
            areas: { name: string | null; deals: number; requests: number }[];
            totals: Record<'verified' | 'qualified' | 'viewings' | 'deals' | 'requests', number>;
            money: Record<string, string | number> | null;
            adverts: { spend: string | null; costPerDeal: string | null } | null;
          }
          const month = () => `${inDays(0).slice(0, 7)}-01`;
          const lastDay = () => {
            const [y, m] = month().split('-').map(Number);
            return new Date(Date.UTC(y!, m, 0)).toISOString().slice(0, 10);
          };
          const report = (who: Caller, from = month(), to = lastDay()) =>
            call<Report>(who, 'sales_report', from, to);
          const economics = (deal_: string, who = sara) =>
            call<Economics>(who, 'deal_economics', deal_);
          const cost = (deal_: string, amount: string, who = sara, key = crypto.randomUUID()) =>
            call(who, 'add_deal_cost', deal_, 'transport', amount, 'DEMO taxi', key);

          it('adds up what a deal brings and what was spent, and corrects only by reversal', async () => {
            const made = await sale();
            await sign(made.deal);
            expect((await economics(made.deal, hoda)).code).toBe('FORBIDDEN');
            expect((await cost(made.deal, '100', hoda)).code).toBe('FORBIDDEN');
            expect((await cost(made.deal, '0')).code).toBe('VALIDATION_FAILED');
            expect(
              (
                await call(
                  sara,
                  'add_deal_cost',
                  made.deal,
                  'referrer',
                  '1',
                  null,
                  crypto.randomUUID(),
                )
              ).code,
            ).toBe('VALIDATION_FAILED');
            const key = crypto.randomUUID();
            expect(await cost(made.deal, '250000', sara, key)).toMatchObject({ ok: true });
            expect(await cost(made.deal, '250000', sara, key)).toMatchObject({ ok: true });
            // 625,000 pounds from each of two parties, less one taxi entered once.
            const before = await economics(made.deal);
            expect(before).toMatchObject({
              revenue: '125000000',
              costTotal: '250000',
              contribution: '124750000',
              collected: '0',
            });
            const id = before.costs[0]!.id;
            const reverse = () => call(sara, 'reverse_deal_cost', id, 'DEMO typed twice');
            expect(await reverse()).toMatchObject({ ok: true });
            expect((await reverse()).code).toBe('ALREADY_REVERSED');
            const after = await economics(made.deal);
            expect(after).toMatchObject({ costTotal: '0', contribution: '125000000' });
            expect(after.costs.map((c) => [c.reversal, c.canReverse])).toEqual([
              [false, false],
              [true, false],
            ]);
            await expect(db.admin(`delete from app.deal_costs`)).rejects.toThrow();
          });

          it('counts each thing once, for the person who did it, in Cairo time', async () => {
            const made = await completed();
            const all = await report(boss);
            expect(all.mine).toBe(false);
            expect(all.totals.deals).toBeGreaterThan(0);
            const byArea = all.areas.reduce((sum, a) => sum + a.deals, 0);
            expect(byArea).toBe(all.totals.deals);
            expect(all.people.reduce((sum, p) => sum + p.deals, 0)).toBe(all.totals.deals);
            // Handing a completed deal to someone else does not move the count.
            const mine = (await report(sara)).totals.deals;
            await db.admin(`update app.deals set owner_id = $2 where id = $1`, [
              made.deal,
              await staffId(noha),
            ]);
            expect((await report(sara)).totals.deals).toBe(mine);
            // A salesperson sees their own, a coordinator no money at all.
            expect((await report(sara)).mine).toBe(true);
            expect((await report(sara)).people).toHaveLength(1);
            expect((await report(hoda)).money).toBeNull();
            expect((await report(hoda)).adverts).toBeNull();
            // Ten minutes before midnight in Cairo belongs to that month, ten after to the next.
            const before = (await report(boss, '2001-01-01', '2001-01-31')).totals.requests;
            await db.admin(
              `update app.leads set created_at = timestamp '2001-01-31 23:50' at time zone 'Africa/Cairo'
             where id = $1`,
              [made.lead],
            );
            expect((await report(boss, '2001-01-01', '2001-01-31')).totals.requests).toBe(
              before + 1,
            );
            expect((await report(boss, '2001-02-01', '2001-02-28')).totals.requests).toBe(0);
            // 00:10 on 1 February in Cairo is still January in UTC.
            await db.admin(
              `update app.leads set created_at = timestamp '2001-02-01 00:10' at time zone 'Africa/Cairo'
               where id = $1`,
              [made.lead],
            );
            expect((await report(boss, '2001-01-01', '2001-01-31')).totals.requests).toBe(before);
            expect((await report(boss, '2001-02-01', '2001-02-28')).totals.requests).toBe(1);
          });

          it('counts a request as qualified from the first time it was, not from a refusal', async () => {
            const made = await sale();
            const total = async () => (await report(boss)).totals.qualified;
            const before = await total();
            const log = (result: string) =>
              db.admin(
                `insert into app.audit_log (actor_account_id, actor_roles, action, record_type, record_id,
                 result, detail)
               select account_id, '{sales}', 'lead.qualify', 'lead', $2, $3, '{}' from app.staff where id = $1`,
                [who, made.lead, result],
              );
            const who = await staffId(sara);
            await log('refused');
            expect(await total()).toBe(before);
            await log('ok');
            await log('ok');
            expect(await total()).toBe(before + 1);
          });

          it('shows collected money net of what went back, and adverts only from managers', async () => {
            const made = await completed();
            await approve(made.deal);
            const collected = async () => Number((await report(boss)).money!.collectedGross);
            const start = await collected();
            await receipt(made.deal, '1000');
            expect(await collected()).toBe(start + 1000);
            await call(fin2, 'request_reversal', (await read_(made.deal)).receipts[0]!.id, 'DEMO');
            await decide(made.deal, boss);
            expect(await collected()).toBe(start);

            const area = (await db.admin<{ id: string }>(`select id from app.areas limit 1`))[0]!
              .id;
            const spend = (who: Caller) => call(who, 'set_ad_spend', month(), area, '600000');
            expect((await spend(sara)).code).toBe('FORBIDDEN');
            expect((await spend(fin)).code).toBe('FORBIDDEN');
            expect(await spend(boss)).toMatchObject({ ok: true });
            const after = await report(boss);
            expect(after.adverts!.spend).toBe('600000');
            expect(after.adverts!.costPerDeal).toBe(
              String(Math.round(600000 / after.totals.deals)),
            );
            // Not a whole month: no cost per deal.
            expect((await report(boss, month(), month())).adverts).toBeNull();
          });

          it('D-12: hands finance the facts of each movement, with no share worked out', async () => {
            const made = await completed();
            await approve(made.deal);
            await receipt(made.deal, '1000');
            const data = (who: Caller) =>
              call<Result & { money: Record<string, unknown>[] }>(who, 'incentive_data', month());
            expect((await data(sara)).code).toBe('FORBIDDEN');
            expect((await data(hoda)).code).toBe('FORBIDDEN');
            const rows = (await data(fin)).money.filter((r) => r.amount === '1000');
            expect(rows.length).toBeGreaterThan(0);
            expect(Object.keys(rows[0]!).sort()).toEqual(
              [
                'addedBy',
                'amount',
                'capacity',
                'closer',
                'dealNo',
                'kind',
                'lineGross',
                'lineNet',
                'lineNo',
                'lineVat',
                'ownerConsentBy',
                'paidOn',
                'recordedOn',
                'receiptNo',
                'source',
                'sourceStaff',
              ].sort(),
            );
            // Who did what is as it was then, whatever changes afterwards (BR-74).
            const [{ ref_no: dealNo }] = (await db.admin<{ ref_no: string }>(
              `select ref_no from app.deals where id = $1`,
              [made.deal],
            )) as [{ ref_no: string }];
            await db.admin(
              `insert into app.agreement_events (agreement_id, kind, channel, staff_id)
               select a.id, 'created', 'paper', $2 from app.agreements a
               join app.deals d on d.property_id = a.property_id where d.id = $1`,
              [made.deal, await staffId(sara)],
            );
            const facts = async () =>
              (await data(fin)).money.find((r) => r.dealNo === dealNo && r.amount === '1000')!;
            const before = await facts();
            expect(before).toMatchObject({
              closer: expect.any(String) as unknown,
              sourceStaff: expect.any(String) as unknown,
              ownerConsentBy: expect.any(String) as unknown,
            });
            const other = await staffId(noha);
            await db.admin(`update app.deals set owner_id = $2 where id = $1`, [made.deal, other]);
            await db.admin(
              `update app.properties set source_staff_id = $2
               where id = (select property_id from app.deals where id = $1)`,
              [made.deal, other],
            );
            expect(await facts()).toMatchObject({
              closer: before.closer,
              sourceStaff: before.sourceStaff,
              ownerConsentBy: before.ownerConsentBy,
            });
            // A reversal made now takes nothing out of the month the money arrived in.
            await db.admin(`alter table app.receipts disable trigger all`);
            await db.admin(
              `update app.receipts set paid_on = '2001-01-15' where line_id in
                 (select id from app.commission_lines where deal_id = $1)`,
              [made.deal],
            );
            await db.admin(`alter table app.receipts enable trigger all`);
            await call(fin2, 'request_reversal', (await read_(made.deal)).receipts[0]!.id, 'DEMO');
            await decide(made.deal, boss);
            const sum = async (of: string) =>
              (await call<Result & { money: { amount: string }[] }>(fin, 'incentive_data', of))
                .money;
            expect((await sum('2001-01-01')).map((r) => r.amount)).toEqual(['1000']);
            expect((await sum(month())).map((r) => r.amount)).toContain('-1000');
            expect(
              await db.admin(
                `select count(*)::int > 0 as logged from app.audit_log where action = 'report.export'`,
              ),
            ).toEqual([{ logged: true }]);
          });
        });
      });
    });

    it('BR-62: hands a running deal over before the account closes', async () => {
      const { slugs } = await halls();
      const found = await client(slugs.hall!);
      // New requests go to whoever has the least work, so say whose this one is.
      await db.admin(
        `update app.leads set assignee_id = $2
           where id = (select lead_id from app.documented_agreements where id = $1)`,
        [found.agreement, await staffId(sara)],
      );
      const made = await open(found.agreement);
      const staff = await staffId(sara);
      const next = await db.staff('+201000000953', 'sales');
      await db.areas(next, '10th-of-ramadan');
      const [to, coordinator] = [await staffId(as(next)), await staffId(hoda)];
      expect((await call(boss, 'deactivate_staff', staff)).code).toBe('STAFF_HAS_OPEN_WORK');
      expect((await call(boss, 'hand_over_work', staff, coordinator)).code).toBe(
        'CANNOT_RUN_DEALS',
      );
      expect(await call(boss, 'hand_over_work', staff, to)).toMatchObject({ ok: true });
      const view = await deal(made.id, as(next));
      expect(view.ownerId).toBe(to);
      expect(view.history[0]).toMatchObject({ to: 'preliminary', reason: 'hand_over' });
      expect(await call(boss, 'deactivate_staff', staff)).toMatchObject({ ok: true });
    });
  });
});

// ---------------------------------------------------------------- module 2.5

describe('owner consent, agreements, representation and broker terms', () => {
  let phones = 0;
  const server = <T = Result>(fn: string, ...args: unknown[]) => call<T>(SERVER, fn, ...args);
  beforeAll(async () => {
    await db.admin(
      `insert into app.content_versions (kind, version_no, body_ar)
         values ('owner_consent', 1, 'DEMO owner statement')`,
    );
    // The term has no default (D-18), and the tax treatment waits for D-04.
    await db.admin(
      `insert into app.policy_versions (version_no, effective_at, reason, values)
         select max(version_no) + 1, now(), 'DEMO term and tax',
           (app.current_policy()).values
           || '{"vat_rate": "0.14", "vat_mode": "added", "consent_months": 6}'
         from app.policy_versions`,
    );
  });
  const fresh = async (change: object = {}) => {
    const phone = `+2012400${String(++phones).padStart(5, '0')}`;
    const made = await drafted({ ownerPhone: phone, ...change });
    // `drafted` wrote down a spoken answer. These tests start from nothing.
    await db.admin(`delete from app.owner_consents where property_id = $1`, [made.id]);
    const { operation } = (await read(made.id)).scopes[0]!;
    return { ...made, phone, operation };
  };
  interface Consent extends Result {
    operations: {
      operation: string;
      state: string;
      terms: string | null;
      waiting: unknown;
      agreement: { id: string; rate: string; rateChanged: boolean } | null;
    }[];
    representation: { id: string; state: string; terms: { id: string } | null } | null;
    sameNumber: number;
  }
  const consent = (id: string, who = noha) => call<Consent>(who, 'property_consent', id);
  const stateOf = async (id: string) => (await consent(id)).operations[0]!.state;
  const send = (id: string, operation: string, who = noha) =>
    call(who, 'send_owner_consent', id, operation);
  const lastMessage = async (id: string, type: string) =>
    (
      await db.admin<{ id: string; recipient: string }>(
        `select id, recipient from app.messages where record_id = $1 and type = $2
         order by created_at desc, id limit 1`,
        [id, type],
      )
    )[0]!;
  /** As Meta reports it: the button's text, the sender, and the message that was quoted. */
  const reply = async (message: string | null, from: string | null, word: string) =>
    db.admin(
      `insert into app.message_replies (provider_id, sender, sender_id, message_id, body, at)
       values ($1, $2, $2, $3, $4, now())`,
      [crypto.randomUUID(), from, message, word],
    );

  it('BR-69, T20, T21: only «موافق» from that number on that message makes an agreement', async () => {
    const { id, phone, operation, listing } = await fresh();
    expect((await publish(noha, id)).code).toBe('LISTING_NOT_READY');
    expect(await send(id, operation)).toMatchObject({ ok: true });
    expect((await send(id, operation)).code).toBe('CONSENT_WAITING');
    const message = await lastMessage(id, 'owner_consent');
    expect(message.recipient).toBe(phone);
    await reply(message.id, '+201999999999', 'موافق');
    await reply(null, phone, 'موافق');
    await reply(message.id, null, 'موافق');
    expect(await stateOf(id)).toBe('not_requested');
    await reply(message.id, phone, 'موافق.');
    await reply(message.id, phone, 'موافق');
    const [op] = (await consent(id)).operations;
    expect(op).toMatchObject({ state: 'agreed', waiting: null });
    const [agreement] = await db.admin<{ n: number }>(
      `select count(*)::int as n from app.agreements where property_id = $1`,
      [id],
    );
    expect(agreement!.n).toBe(1);
    // BR-69: the text, the number and the reply are kept.
    const [event] = await db.admin<{ body: string; phone: string; reply: string }>(
      `select body, phone, reply from app.agreement_events where agreement_id = $1`,
      [op!.agreement!.id],
    );
    expect(event).toMatchObject({ phone, reply: 'موافق.' });
    expect(event!.body).toContain('DEMO owner statement');
    await expect(db.admin(`update app.agreement_events set reply = 'x'`)).rejects.toThrow();
    const l = await one(id);
    expect(await call(noha, 'publish_listing', listing, l.version, false)).toMatchObject({
      ok: true,
    });
  });

  it('BR-70, T22: a spoken or refused answer makes no agreement', async () => {
    const { id, operation, phone } = await fresh();
    await send(id, operation);
    const message = await lastMessage(id, 'owner_consent');
    await reply(message.id, phone, 'مش موافق');
    expect(await stateOf(id)).toBe('refused');
    await call(noha, 'record_owner_answer', id, operation, 'verbal', 'DEMO said yes by phone');
    expect(await stateOf(id)).toBe('verbal');
    // A late tap on the old message changes nothing.
    await reply(message.id, phone, 'موافق');
    expect(await stateOf(id)).toBe('verbal');
    expect((await consent(id)).operations[0]!.agreement).toBeNull();
    expect(
      (await call(noha, 'record_owner_answer', id, operation, 'agreed', 'DEMO note')).code,
    ).toBe('VALIDATION_FAILED');
  });

  it('BR-71: a changed number, a changed rate, a withdrawal or the term ends it', async () => {
    const { id, operation, phone } = await fresh();
    await send(id, operation);
    const message = await lastMessage(id, 'owner_consent');
    await reply(message.id, phone, 'موافق');
    expect(await stateOf(id)).toBe('agreed');
    // Without quoting the message nothing is cancelled, and a person is told.
    await reply(null, phone, 'إلغاء');
    expect(await stateOf(id)).toBe('agreed');
    const told = await db.admin(
      `select 1 from app.notifications where kind = 'consent.reply_unmatched' and record_id = $1`,
      [id],
    );
    expect(told.length).toBeGreaterThan(0);
    await reply(message.id, phone, 'إلغاء');
    expect(await stateOf(id)).toBe('not_requested');

    // The job has not run, and the agreement is over all the same.
    await db.admin(`update app.agreements set state = 'active', starts_at = now() - interval '2 days',
      ends_at = now() - interval '1 day' where property_id = '${id}'`);
    expect(await stateOf(id)).toBe('not_requested');
    await server('sweep_agreements');
    const [ended] = await db.admin<{ state: string }>(
      `select state from app.agreements where property_id = $1`,
      [id],
    );
    expect(ended!.state).toBe('expired');

    // A number that changed: neither the old question nor the old answer counts.
    await db.admin(`update app.owner_consents set created_at = now() - interval '2 days'`);
    await send(id, operation);
    const second = await lastMessage(id, 'owner_consent');
    await db.admin(`update app.contacts set phone_e164 = '+201249999999' where phone_e164 = $1`, [
      phone,
    ]);
    await reply(second.id, phone, 'موافق');
    expect(await stateOf(id)).toBe('not_requested');
  });

  it('keeps sale and rent apart, and asks nothing that cannot be shown', async () => {
    const { id, operation } = await fresh();
    const other = operation === 'sale' ? 'rent' : 'sale';
    expect((await send(id, other)).code).toBe('CONSENT_NOT_READY');
    await call(noha, 'record_owner_answer', id, operation, 'verbal', 'DEMO call');
    const [row] = await db.admin<{ s: string }>(`select app.consent_state($1, $2) as s`, [
      id,
      other,
    ]);
    expect(row!.s).toBe('not_requested');
  });

  it('T-07, D-45: never asks a staff number, and «إيقاف» stops the question', async () => {
    const { id, operation, phone } = await fresh();
    await db.admin(`insert into app.message_stops (recipient) values ($1)`, [phone]);
    expect((await send(id, operation)).code).toBe('OWNER_STOPPED');
    await db.admin(`delete from app.message_stops where recipient = $1`, [phone]);
    await send(id, operation);
    const message = await lastMessage(id, 'owner_consent');
    // The owner has ticked no privacy box, and the question still leaves (pending D-67).
    expect(await server('begin_message_send', message.id, { whatsapp: 1 })).toMatchObject({
      send: true,
    });
    await db.admin(
      `update app.property_private set owner_contact_id =
         (select id from app.contacts where phone_e164 = '+201000000003')
       where property_id = $1`,
      [id],
    );
    expect((await send(id, operation)).code).toBe('OWNER_IS_STAFF');
  });

  it('BR-72: a collector asks for their own property only and manages no agreement', async () => {
    const { id, operation } = await fresh();
    expect((await send(id, operation, amr)).code).toBe('NOT_FOUND');
    expect(await consent(id, amr)).toMatchObject({ ok: false });
    expect((await call(amr, 'end_agreement', id, crypto.randomUUID(), 'voided', 'DEMO')).code).toBe(
      'FORBIDDEN',
    );
  });

  it('BR-35, BR-10: a broker’s unit needs the owner’s word before terms and publication', async () => {
    const { id, operation, phone } = await fresh();
    await db.admin(
      `update app.properties set source = 'broker', source_staff_id = null where id = $1`,
      [id],
    );
    await call(noha, 'record_owner_answer', id, operation, 'verbal', 'DEMO call');
    expect((await publish(noha, id)).code).toBe('LISTING_NOT_READY');
    const ask = (broker: string) =>
      call(noha, 'send_representation', id, 'DEMO Broker', broker, 'DEMO-REG-1');
    expect((await ask(phone)).code).toBe('BROKER_IS_OWNER');
    // D-108: the broker's registration was verified first.
    expect((await ask('+201248888888')).code).toBe('BROKER_NOT_VERIFIED');
    await db.admin(
      `with c as (insert into app.contacts (phone_e164, name)
         values ('+201248888888', 'DEMO Broker') returning id),
       a as (insert into app.accounts (contact_id, kind) select id, 'external' from c returning id),
       g as (insert into app.account_roles (account_id, role) select id, 'broker' from a),
       r as (insert into app.verification_requests (account_id, subject, claimed_name,
           registration_no) select id, 'broker', 'DEMO Broker', 'DEMO-REG-1' from a returning id)
       insert into app.verification_decisions (request_id, verdict, expires_on, decided_by)
       select r.id, 'approved', '2030-01-01', s.id from r, app.staff s limit 1`,
    );
    const made = await ask('+201248888888');
    expect(made).toMatchObject({ ok: true });
    const accept = () =>
      call(noha, 'accept_broker_terms', id, made.id, 'DEMO Broker', 'DEMO signed form');
    expect((await accept()).code).toBe('NOT_FOUND');
    const message = await lastMessage(id, 'owner_representation');
    await reply(message.id, '+201248888888', 'موافق');
    expect((await consent(id)).representation!.state).toBe('sent');
    await reply(message.id, phone, 'موافق');
    expect((await consent(id)).representation!.state).toBe('confirmed');
    expect(await accept()).toMatchObject({ ok: true });
    expect((await accept()).code).toBe('AGREEMENT_EXISTS');
    const terms = (await consent(id)).representation!.terms!;
    expect(await call(noha, 'withdraw_broker_terms', id, terms.id)).toMatchObject({ ok: true });
    expect(await publish(noha, id)).toMatchObject({ ok: true });
  });

  it('BR-69, BR-71: a signed paper, and the two ways an agreement is ended', async () => {
    const { id, operation, phone } = await fresh();
    const scan = await paper(noha, id, 'owner_agreement');
    const rate = operation === 'sale' ? '0.01' : '1';
    const record = (all: boolean, who = noha) =>
      call(who, 'record_paper_agreement', id, operation, scan.id, rate, '2031-01-01', all);
    expect((await record(false, amr)).code).toBe('FORBIDDEN');
    expect(await record(true)).toMatchObject({ ok: true });
    expect((await record(true)).code).toBe('AGREEMENT_EXISTS');
    const first = (await consent(id)).operations[0]!;
    // A negotiated rate on paper is not a rate that changed.
    expect(first).toMatchObject({ state: 'agreed', agreement: { rateChanged: false } });
    const end = (agreement: string, kind: string) =>
      call(kind === 'voided' ? boss : noha, 'end_agreement', id, agreement, kind, 'DEMO reason');
    // D-01: only top management says that a consent was never valid.
    expect(
      (await call(noha, 'end_agreement', id, first.agreement!.id, 'voided', 'DEMO')).code,
    ).toBe('FORBIDDEN');
    expect(await end(first.agreement!.id, 'voided')).toMatchObject({ ok: true });
    expect((await end(first.agreement!.id, 'voided')).code).toBe('AGREEMENT_ENDED');
    expect(await stateOf(id)).toBe('not_requested');
    expect(await record(false)).toMatchObject({ ok: true });
    const second = (await consent(id)).operations[0]!.agreement!;
    expect(await end(second.id, 'revoked')).toMatchObject({ ok: true });
    const events = await db.admin<{ kind: string }>(
      `select e.kind from app.agreement_events e join app.agreements a on a.id = e.agreement_id
       where a.owner_phone = $1 order by e.id`,
      [phone],
    );
    expect(events.map((e) => e.kind)).toEqual(['created', 'voided', 'created', 'revoked']);
  });

  it('T-07: keeps a reviewer’s own call to the owner, never the adder’s', async () => {
    const { id } = await fresh();
    expect(await call(dina, 'record_owner_check', id, false, 'DEMO not confirmed')).toMatchObject({
      ok: true,
    });
    expect((await call(amr, 'record_owner_check', id, true, null)).code).toBe('FORBIDDEN');
    const [check] = await db.admin(
      `select confirmed, note from app.owner_checks where property_id = $1`,
      [id],
    );
    expect(check).toEqual({ confirmed: false, note: 'DEMO not confirmed' });
  });

  it('D-57: tells the owner of a viewing, keeps one message after a change, none after a cancel', async () => {
    const hoda = as(await db.staff('+201000000077', 'coordinator'));
    const made = await fresh();
    await call(noha, 'record_owner_answer', made.id, made.operation, 'verbal', 'DEMO call');
    expect(await publish(noha, made.id)).toMatchObject({ ok: true });
    const [lead] = await db.admin<{ id: string }>(
      `with c as (insert into app.contacts (phone_e164) values ('+201248000001') returning id)
       insert into app.leads (contact_id, listing_id, property_id, area_id, source, stage, given_name)
       select c.id, l.id, l.property_id, p.area_id, 'phone', 'qualified', 'DEMO Client'
       from c, app.listings l join app.properties p on p.id = l.property_id where l.id = $1
       returning id`,
      [made.listing],
    );
    const when = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
    const set = await call(hoda, 'schedule_viewing', lead!.id, when(), 'DEMO square', null);
    expect(set).toMatchObject({ ok: true });
    const owners = () =>
      db.admin<{ id: string; state: string }>(
        `select id, state from app.messages where type = 'owner_viewing' and record_id = $1
         order by created_at, id`,
        [set.id],
      );
    const queued = async () => (await owners()).filter((m) => m.state === 'queued');
    expect(await queued()).toHaveLength(1);
    await call(hoda, 'change_viewing', set.id, 1, when(), 'DEMO square');
    const [waiting, ...more] = await queued();
    expect(more).toEqual([]);
    await call(hoda, 'cancel_viewing', set.id, 2, 'other', 'DEMO');
    expect(await queued()).toEqual([]);
    // And one that is still waiting does leave.
    const next = await call(hoda, 'schedule_viewing', lead!.id, when(), 'DEMO square', null);
    const [fresh2] = await db.admin<{ id: string }>(
      `select id from app.messages where type = 'owner_viewing' and record_id = $1`,
      [next.id],
    );
    expect(await server('begin_message_send', fresh2!.id, { whatsapp: 1 })).toMatchObject({
      send: true,
    });
    expect(waiting).toBeDefined();
  });
});

// Runs last, on everything the journeys above left behind: clients with acknowledgments and
// viewings, owners with consents and agreements, brokers, referrers and parties to deals.
describe('anonymising people who did real business', () => {
  /** Where a number or a name may stay: evidence, and rows that only take new entries. */
  const KEPT = [
    'acknowledgments.phone',
    'agreement_events.phone',
    'agreements.owner_phone',
    // Only for the messages that evidence points to, checked below.
    'message_replies.sender',
    'message_replies.sender_id',
    'messages.recipient',
    'owner_checks.phone',
    'owner_consents.phone',
    'representations.phone',
  ];

  it('says what stands in the way of each kind of open business', async () => {
    const rows = await db.admin<{ code: string }>(
      `select distinct unnest(app.erasure_blockers(id)) as code from app.contacts
       where anonymised_at is null order by 1`,
    );
    // PENDING_VERIFICATION is tried in apps/api/test/privacy.test.ts.
    expect(rows.map((r) => r.code)).toEqual([
      'LIVE_AGREEMENT',
      'LIVE_LISTING',
      'LIVE_PROTECTION',
      'OPEN_CONSENT',
      'OPEN_DEAL',
      'OPEN_LEAD',
      'OPEN_MONEY',
      'OPEN_REFERRAL',
      'STAFF',
    ]);
  });

  it('removes the number and the name from everything that is not listed as kept', async () => {
    const people = await db.admin<{ id: string; phone: string; name: string | null }>(
      `select c.id, c.phone_e164 as phone, c.name from app.contacts c
       where c.anonymised_at is null and not exists (select 1 from app.accounts a
         where a.contact_id = c.id and a.kind = 'staff')`,
    );
    expect(people.length).toBeGreaterThan(10);
    for (const { id } of people) await db.admin(`select app.anonymise_contact($1)`, [id]);

    const patterns = people.flatMap((p) => [`%${p.phone.slice(1)}%`, `%0${p.phone.slice(3)}%`]);
    const columns = await db.admin<{ t: string; c: string }>(
      `select table_name as t, column_name as c from information_schema.columns
       where table_schema = 'app' and data_type in ('text', 'jsonb', 'ARRAY')
         and is_generated = 'NEVER' order by 1, 2`,
    );
    const found: string[] = [];
    for (const { t, c } of columns) {
      const [row] = await db.admin<{ n: number }>(
        `select count(*)::int as n from app."${t}" where "${c}"::text like any ($1::text[])`,
        [patterns],
      );
      if (row!.n > 0) found.push(`${t}.${c}`);
    }
    expect(found).toEqual(KEPT);

    const [loose] = await db.admin<{ n: number }>(
      `select (select count(*) from app.messages m where m.recipient like any ($1::text[])
           and m.id not in (select app.evidence_messages()))
         + (select count(*) from app.message_replies r where r.sender like any ($1::text[])
           and (r.message_id is null or r.message_id not in (select app.evidence_messages())))
         as n`,
      [patterns],
    );
    expect(Number(loose!.n)).toBe(0);

    const names = [...new Set(people.flatMap((p) => (p.name ? [p.name] : [])))];
    const named: string[] = [];
    for (const { t, c } of columns) {
      const [row] = await db.admin<{ n: number }>(
        `select count(*)::int as n from app."${t}" where "${c}"::text like any ($1::text[])`,
        [names.map((n) => `%${n}%`)],
      );
      if (row!.n > 0) named.push(`${t}.${c}`);
    }
    expect(named).toEqual([
      'broker_terms.accepted_by',
      // Only in the message of a representation, which is evidence.
      'messages.params',
      // Only where the owner's number is a staff member's, who cannot be erased.
      'property_private.owner_name',
      'representations.body',
      'representations.broker_name',
      // A broker's request for the role is part of how they were verified.
      'verification_requests.claimed_name',
    ]);
    const [other] = await db.admin<{ n: number }>(
      `select (select count(*) from app.messages m where m.params::text like any ($1::text[])
           and m.id not in (select app.evidence_messages()))
         + (select count(*) from app.property_private x where x.owner_name like any ($1::text[])
           and not exists (select 1 from app.accounts a
             where a.contact_id = x.owner_contact_id and a.kind = 'staff')
           and x.owner_contact_id is not null)
         as n`,
      [names.map((n) => `%${n}%`)],
    );
    expect(Number(other!.n)).toBe(0);

    // Every property, request and deal still opens.
    for (const { id } of await db.admin<{ id: string }>(`select id from app.properties`))
      expect(await read(id, dina)).toMatchObject({ ok: true });
  });
});
