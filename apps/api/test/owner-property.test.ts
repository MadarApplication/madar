import type { OwnerPortal, OwnerSubmissions, Property, propertyPage } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ScannerUnavailable } from '../src/gateways/ports';
import { camera, pdf } from './files';
import { addStaff, type Browser, PUBLIC, signInStaff, STAFF, TestApi, testEnv } from './support';

/** An owner adds a property: theirs only, completed by staff, and reviewed like any other. */
const OWNER = '+201200000021';
const OTHER = '+201200000022';
const NAMED = '+201200000023';

let api: TestApi;
let noha: Browser, dina: Browser, sami: Browser, cora: Browser, hoda: Browser;
let owner: Browser, other: Browser, named: Browser;
let areaId: string;
let privacy: string;

beforeAll(async () => {
  api = await TestApi.create({ ...testEnv, PORTALS: 'on' });
  const people = [
    ['+201000000001', 'sales_manager'],
    ['+201000000002', 'system_reviewer'],
    ['+201000000003', 'sales'],
    ['+201000000004', 'data_collector'],
    ['+201000000005', 'coordinator'],
  ] as const;
  for (const [phone, role] of people) await addStaff(api, phone, role);
  await api.db.admin(
    `insert into app.staff_areas (staff_id, area_id)
     select s.id, a.id from app.staff s, app.areas a where a.code = '10th-of-ramadan'`,
  );
  areaId = (
    await api.db.admin<{ id: string }>(`select id from app.areas where code = '10th-of-ramadan'`)
  )[0]!.id;
  privacy = await api.db.privacyText();
  [noha, dina, sami, cora, hoda] = (await Promise.all(
    people.map(([p]) => signInStaff(api, p)),
  )) as [Browser, Browser, Browser, Browser, Browser];
  api.scanner = {
    scan: async (file) => {
      await new Response(file).arrayBuffer();
      const signaturesAt = new Date().toISOString();
      return { verdict: 'clean', finding: null, engine: 'DEMO', signaturesAt };
    },
  };
  [owner, other, named] = [api.browser(PUBLIC), api.browser(PUBLIC), api.browser(PUBLIC)];
  await owner.login(api, OWNER, 'customer_login', privacy);
  await other.login(api, OTHER, 'customer_login', privacy);
  await named.login(api, NAMED, 'customer_login', privacy);
});

const measures = {
  areaM2: 900,
  heightM: 7,
  powerKva: 250,
  loadingDoors: 2,
  frontageM: null,
};
const input = (change: object = {}) => ({
  type: 'warehouse',
  areaId,
  name: 'DEMO Owner store',
  ownerName: 'DEMO Owner',
  landM2: 1200,
  specs: { fire_system: true },
  buildings: 2,
  measures,
  offers: [{ operation: 'rent', price: '5000000' }],
  division: null,
  ...change,
});
const division = {
  components: [
    { name: 'DEMO hall', kind: 'building', areaM2: 600, heightM: 7, powerKva: 200 },
    { name: 'DEMO office', kind: 'floor', areaM2: 300, heightM: 3, powerKva: null },
  ],
  facilities: [{ name: 'DEMO gate', capacity: null, usageRight: 'DEMO shared' }],
  parts: [{ name: 'DEMO hall only', components: [0], price: '3000000' }],
};
const add = (b: Browser, body: object = input(), key: string = crypto.randomUUID()) =>
  b.call<{ id: string }>('POST', '/owner/properties', body, { 'idempotency-key': key });
const mine = async (b: Browser) => {
  const reply = await b.call<OwnerSubmissions>('GET', '/owner/submissions');
  expect(reply.status, api.logs.join('\n')).toBe(200);
  return reply.data.submissions;
};
const read = async (id: string, b = noha) => {
  const reply = await b.call<Property>('GET', `/properties/${id}`);
  expect(reply.status, api.logs.join('\n')).toBe(200);
  return reply.data;
};
const upload = (b: Browser, id: string, kind: string, file: unknown) =>
  b.call<{ state: string }>('POST', `/owner/properties/${id}/uploads?kind=${kind}`, file);

describe('a property added by its owner', () => {
  let id: string;

  it('is a draft with the source owner and the number of the session', async () => {
    const key = crypto.randomUUID();
    // A number in the body is not read.
    const first = await add(owner, input({ ownerPhone: OTHER }), key);
    expect(first.status, api.logs.join('\n')).toBe(200);
    id = first.data.id;
    expect((await add(owner, input({ ownerPhone: OTHER }), key)).data.id).toBe(id);
    const p = await read(id);
    expect(p).toMatchObject({
      state: 'draft',
      addedBy: null,
      buildings: 2,
      address: null,
      owner: { name: 'DEMO Owner', phone: OWNER },
    });
    expect(p.components).toHaveLength(1);
    const list = await noha.call<z.infer<typeof propertyPage>>('GET', '/properties');
    expect(list.data.properties.find((r) => r.id === id)).toMatchObject({ addedBy: null });
    expect(await mine(owner)).toMatchObject([{ id, state: 'received', canSplit: true }]);
    expect(await mine(other)).toEqual([]);
    // Not a verified property yet.
    expect((await owner.call<OwnerPortal>('GET', '/owner/portal')).data.properties).toEqual([]);
    expect((await api.browser(PUBLIC).call('GET', '/owner/submissions')).status).toBe(401);
    expect((await add(hoda, input())).status).toBe(404);
  });

  it('tells sales and their managers, and nobody who only collects', async () => {
    const told = await api.db.admin<{ role: string }>(
      `select distinct r.role from app.notifications n join app.staff_roles r on r.staff_id = n.staff_id
       where n.kind = 'property.owner_added' order by 1`,
    );
    expect(told.map((t) => t.role)).toEqual(['sales', 'sales_manager']);
  });

  it('refuses a type that the area does not have, and a sale of a part', async () => {
    const shop = await add(other, input({ type: 'shop', specs: {}, buildings: null }));
    expect(shop.code).toBe('INVALID_PROPERTY');
    const sale = await add(
      other,
      input({ division: { ...division, parts: [{ ...division.parts[0], operation: 'sale' }] } }),
    );
    // The field does not exist: a part is offered for rent.
    expect(sale.status, api.logs.join('\n')).toBe(200);
    const parts = await read(sale.data.id);
    expect(parts.scopes.filter((s) => !s.whole).map((s) => s.operation)).toEqual(['rent']);
  });

  it('takes photos and papers from its owner only', async () => {
    expect((await upload(other, id, 'ownership', pdf(id))).status).toBe(404);
    expect((await upload(owner, id, 'contract', pdf(id))).status).toBe(422);
    const paper = await upload(owner, id, 'ownership', pdf(id));
    expect(paper.data, api.logs.join('\n')).toMatchObject({ state: 'available' });
    expect((await upload(owner, id, 'photo', camera(800, 600))).status).toBe(200);
    expect(await mine(owner)).toMatchObject([{ photos: 1, papers: 1 }]);
    const p = await read(id);
    expect(p.documents.map((d) => d.uploadedBy)).toEqual([null, null]);
  });

  it('is divided by its owner once, and only by them', async () => {
    const [s] = await mine(owner);
    const split = (b: Browser, version: number) =>
      b.call('POST', `/owner/properties/${id}/parts`, { version, ...division });
    expect((await split(other, s!.version)).status).toBe(404);
    expect((await split(owner, s!.version + 9)).code).toBe('STALE_VERSION');
    expect((await split(owner, s!.version)).status, api.logs.join('\n')).toBe(200);
    const p = await read(id);
    expect(p.components.map((c) => c.name)).toEqual(['DEMO hall', 'DEMO office']);
    expect(p.facilities).toHaveLength(1);
    // The whole is made of both, and the part of the first (BR-26, BR-28).
    expect(p.scopes.map((x) => [x.whole, x.componentIds.length]).sort()).toEqual([
      [false, 1],
      [true, 2],
    ]);
    expect((await split(owner, p.version)).code).toBe('PROPERTY_LOCKED');
  });

  it('is completed by staff and reviewed by two others, and then is the owner’s to see', async () => {
    // A collector did not add it, so its papers and its owner are not theirs to see.
    expect((await read(id, cora)).owner).toBeNull();
    const draft = await read(id, sami);
    const saved = await sami.call('PATCH', `/properties/${id}`, {
      version: draft.version,
      type: draft.type,
      areaId: draft.areaId,
      name: draft.name,
      landM2: draft.landM2,
      specs: draft.specs,
      address: 'DEMO street',
      plot: 'DEMO 7',
      ownerName: 'DEMO Owner',
      ownerPhone: OWNER,
      ownerInformed: true,
      represented: false,
      location: null,
    });
    expect(saved.status, api.logs.join('\n')).toBe(200);
    expect((await read(id)).buildings).toBe(2);
    const { version } = await read(id, sami);
    const sent = await sami.call('POST', `/properties/${id}/submit`, { version });
    expect(sent.status, api.logs.join('\n')).toBe(200);
    const [asked] = await api.db.admin<{ n: string }>(
      `select count(*) as n from app.notifications where kind = 'property.first_review'
       and record_id = $1`,
      [id],
    );
    expect(Number(asked!.n)).toBeGreaterThan(0);
    expect((await mine(owner))[0]).toMatchObject({ state: 'checking', canUpload: false });
    expect((await upload(owner, id, 'photo', camera(800, 600))).code).toBe('PROPERTY_LOCKED');

    for (const reviewer of [dina, noha]) {
      const p = await read(id, reviewer);
      const reply = await reviewer.call('POST', `/properties/${id}/reviews`, {
        decision: 'approve',
        version: p.version,
        checklist: { ownership: true, owner: true, licence: 'not_needed' },
        documentIds: p.documents.filter((d) => d.kind === 'ownership').map((d) => d.id),
      });
      expect(reply.status, api.logs.join('\n')).toBe(200);
    }
    expect(await mine(owner)).toEqual([]);
    const portal = (await owner.call<OwnerPortal>('GET', '/owner/portal')).data;
    expect(portal.properties.map((p) => p.id)).toEqual([id]);
  });

  it('goes back to the sales staff when returned, and is never divided again once verified', async () => {
    const draft = await add(other);
    const theirs = draft.data.id;
    const complete = async () => {
      const p = await read(theirs, sami);
      const saved = await noha.call('PATCH', `/properties/${theirs}`, {
        version: p.version,
        type: p.type,
        areaId: p.areaId,
        name: p.name,
        landM2: p.landM2,
        specs: p.specs,
        address: 'DEMO road',
        plot: 'DEMO 9',
        ownerName: 'DEMO Owner',
        ownerPhone: OTHER,
        ownerInformed: true,
        represented: false,
        location: null,
      });
      expect(saved.status, api.logs.join('\n')).toBe(200);
    };
    const send = async (b: Browser) => {
      const { version } = await read(theirs, b);
      const sent = await b.call('POST', `/properties/${theirs}/submit`, { version });
      expect(sent.status, api.logs.join('\n')).toBe(200);
    };
    const review = async (b: Browser, decision: 'approve' | 'return') => {
      const p = await read(theirs, b);
      return b.call('POST', `/properties/${theirs}/reviews`, {
        decision,
        version: p.version,
        notes: decision === 'return' ? 'DEMO note' : undefined,
        checklist: { ownership: true, owner: true, licence: 'not_needed' },
        documentIds: p.documents.filter((d) => d.kind === 'ownership').map((d) => d.id),
      });
    };
    const waiting = async (b: Browser) =>
      (
        await b.call<z.infer<typeof propertyPage>>('GET', '/properties?waiting=1')
      ).data.properties.map((r) => r.id);

    // Dividing keeps what staff wrote.
    await complete();
    const p = await read(theirs);
    const divided = await other.call('POST', `/owner/properties/${theirs}/parts`, {
      version: p.version,
      ...division,
    });
    expect(divided.status, api.logs.join('\n')).toBe(200);
    expect((await read(theirs)).address).toBe('DEMO road');
    expect((await upload(other, theirs, 'ownership', pdf(theirs))).status).toBe(200);

    await send(noha);
    expect((await review(dina, 'return')).status, api.logs.join('\n')).toBe(200);
    expect(await waiting(sami)).toContain(theirs);
    expect(await waiting(cora)).not.toContain(theirs);
    expect((await mine(other)).find((s) => s.id === theirs)).toMatchObject({
      state: 'needs_more',
      canUpload: true,
    });

    await send(noha);
    expect((await review(dina, 'approve')).status, api.logs.join('\n')).toBe(200);
    // Who completed it does not approve it.
    expect((await review(noha, 'approve')).status).not.toBe(200);
  });

  it('does not divide a property that was verified and then reopened', async () => {
    const [done] = (await owner.call<OwnerPortal>('GET', '/owner/portal')).data.properties;
    const p = await read(done!.id);
    const reopened = await noha.call('POST', `/properties/${done!.id}/reopen`, {
      version: p.version,
      reason: 'DEMO reason',
    });
    expect(reopened.status, api.logs.join('\n')).toBe(200);
    const again = (await mine(owner)).find((s) => s.id === done!.id)!;
    expect(again).toMatchObject({ canSplit: false });
    const split = await owner.call('POST', `/owner/properties/${done!.id}/parts`, {
      version: again.version,
      ...division,
    });
    expect(split.code).toBe('PROPERTY_LOCKED');
  });

  it('says a file is being checked while there is no scanner', async () => {
    const scanner = api.scanner;
    api.scanner = { scan: () => Promise.reject(new ScannerUnavailable('off')) };
    const added = await add(other, input({ offers: [], division }));
    expect(added.status, api.logs.join('\n')).toBe(200);
    const sent = await upload(other, added.data.id, 'ownership', pdf(added.data.id));
    api.scanner = scanner;
    expect(sent.data, api.logs.join('\n')).toMatchObject({ state: 'scanning' });
    const p = await read(added.data.id);
    expect(p.scopes.map((s) => s.whole)).toEqual([false]);
    expect((await mine(other)).find((s) => s.id === added.data.id)).toMatchObject({ papers: 1 });
  });

  it('does not list a draft that staff made with the same number', async () => {
    const before = await mine(other);
    const made = await sami.call<{ id: string }>(
      'POST',
      '/properties',
      {
        type: 'warehouse',
        areaId,
        name: 'DEMO staff store',
        landM2: null,
        specs: {},
        address: null,
        plot: null,
        ownerName: 'DEMO Owner',
        ownerPhone: OTHER,
        ownerInformed: true,
        represented: false,
        location: null,
        source: 'sales',
        measures,
        offers: [{ operation: 'rent', price: '5000000' }],
      },
      { 'idempotency-key': crypto.randomUUID() },
    );
    expect(made.status, api.logs.join('\n')).toBe(200);
    expect(await mine(other)).toEqual(before);
  });

  it('sends a number that waits on a referral to the team instead (D-65)', async () => {
    // An advert that the team saw, with this number, which nobody has followed up yet (BR-33).
    await api.db.admin(
      `insert into app.prospects (ref_no, kind, type_id, area_id, owner_name, owner_phone,
         found_where)
       select 'T-DEMO', 'thread', t.id, $2, 'DEMO', $1, 'DEMO board'
       from app.property_types t where t.code = 'warehouse'`,
      [NAMED, areaId],
    );
    const refused = await add(named);
    expect(refused.code).toBe('OWNER_NUMBER_KNOWN');
    expect(await mine(named)).toEqual([]);
    const [told] = await api.db.admin<{ n: string }>(
      `select count(*) as n from app.notifications where kind = 'owner.number_waiting'`,
    );
    expect(Number(told!.n)).toBeGreaterThan(0);
  });

  it('keeps the number of waiting submissions small', async () => {
    let last = await add(owner);
    for (let i = 0; i < 5; i++) last = await add(owner);
    expect(last.code).toBe('RATE_LIMITED');
    expect(await mine(owner)).toHaveLength(5);
  });
});

describe('with the portals switched off', () => {
  it('has no route for adding a property', async () => {
    const off = await TestApi.create();
    const id = crypto.randomUUID();
    for (const [method, path] of [
      ['GET', '/owner/submissions'],
      ['POST', '/owner/properties'],
      ['POST', `/owner/properties/${id}/parts`],
      ['POST', `/owner/properties/${id}/uploads?kind=photo`],
    ] as const) {
      const reply = await off.browser(PUBLIC).call(method, path);
      expect(reply.status, path).toBe(404);
    }
    expect((await off.browser(STAFF).call('GET', '/owner/submissions')).status).toBe(404);
  });
});
