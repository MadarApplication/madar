import type { NotificationPage, Property, ReviewProperty } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { jpeg, pdf } from './files';
import { addStaff, type Browser, signInStaff, TestApi } from './support';
import { ScannerUnavailable } from '../src/gateways/ports';

/** The rules are tested next to the SQL. Here: the way through the API, from adding to verified. */
let api: TestApi;
let mona: Browser, dina: Browser, noha: Browser, boss: Browser;
let areaId: string;
beforeAll(async () => {
  api = await TestApi.create();
  const people = [
    ['+201000000001', 'sales'],
    ['+201000000002', 'system_reviewer'],
    ['+201000000003', 'sales_manager'],
    ['+201000000004', 'executive'],
  ] as const;
  for (const [phone, role] of people) await addStaff(api, phone, role);
  await api.db.admin(
    `insert into app.staff_areas (staff_id, area_id)
     select s.id, a.id from app.staff s, app.areas a where a.code = '10th-of-ramadan'`,
  );
  areaId = (
    await api.db.admin<{ id: string }>(`select id from app.areas where code = '10th-of-ramadan'`)
  )[0]!.id;
  [mona, dina, noha, boss] = (await Promise.all(people.map(([p]) => signInStaff(api, p)))) as [
    Browser,
    Browser,
    Browser,
    Browser,
  ];
  api.scanner = {
    scan: async (file) => {
      await new Response(file).arrayBuffer();
      const signaturesAt = new Date().toISOString();
      return { verdict: 'clean', finding: null, engine: 'DEMO', signaturesAt };
    },
  };
});

const whole = { areaM2: 400.25, heightM: 8.5, powerKva: 200, loadingDoors: 0, frontageM: null };
const input = (change: object = {}) => ({
  type: 'factory',
  areaId,
  name: 'DEMO Warehouse',
  landM2: null,
  specs: { activity: 'DEMO', crane: false },
  address: 'DEMO address',
  plot: 'DEMO 1',
  ownerName: 'DEMO Owner',
  ownerPhone: '٠١١٠٠٠٠٠٠٠١',
  ownerInformed: true,
  represented: false,
  location: { lat: 30.3, lng: 31.7 },
  source: 'sales',
  measures: whole,
  offers: [
    { operation: 'rent', price: '9500000' },
    { operation: 'sale', price: null },
  ],
  ...change,
});
const post = (b: Browser, body: object, key: string = crypto.randomUUID()) =>
  b.call<{ id: string }>('POST', '/properties', body, { 'idempotency-key': key });
const read = async (id: string, b = mona) =>
  (await b.call<Property>('GET', `/properties/${id}`)).data;
async function upload(id: string, kind: string, file: unknown) {
  const query = `recordType=property&recordId=${id}&kind=${kind}`;
  const sent = await mona.call<{ id: string }>('POST', `/documents/uploads?${query}`, file);
  await mona.call('POST', `/documents/${sent.data.id}/finalize`);
}

describe('a property, from adding to verified', () => {
  let id: string;
  it('is added with everything that was entered', async () => {
    const added = await post(mona, input());
    expect(added.status).toBe(200);
    id = added.data.id;
    expect(await read(id)).toMatchObject({
      state: 'draft',
      missing: ['price'],
      specs: { activity: 'DEMO', crane: false },
      owner: { name: 'DEMO Owner', phone: '+201100000001' },
      location: { lat: 30.3, lng: 31.7 },
      components: [whole],
      scopes: [
        { operation: 'rent', price: '9500000' },
        { operation: 'sale', price: null },
      ],
      can: { edit: true, submit: true, review: false },
    });
  });

  it('is divided, offered in part and priced', async () => {
    const before = await read(id);
    const parts = await mona.call('PUT', `/properties/${id}/components`, {
      version: before.version,
      components: [
        { ...whole, id: before.components[0]!.id, name: 'A', kind: 'building' },
        { ...whole, id: null, name: 'B', kind: 'building' },
      ],
      facilities: [{ name: 'Yard', capacity: null, usageRight: 'Shared' }],
    });
    expect(parts.status).toBe(200);
    const { components, scopes } = await read(id);
    const part = { name: 'Building B', componentIds: [components[1]!.id] };
    const scope = { operation: 'rent', part, price: '4000000' };
    expect((await mona.call('POST', `/properties/${id}/scopes`, scope)).status).toBe(200);
    const sale = scopes.find((s) => s.operation === 'sale')!.id;
    const rent = (await read(id)).scopes.find((s) => !s.whole)!.id;
    const path = `/properties/${id}/scopes`;
    expect((await mona.call('POST', `${path}/${sale}/price`, { price: '1' })).status).toBe(200);
    expect((await mona.call('POST', `${path}/${rent}/remove`)).status).toBe(200);
    expect(await read(id)).toMatchObject({ missing: [], facilities: [{ name: 'Yard' }] });
    const partSale = await mona.call('POST', path, { ...scope, operation: 'sale' });
    expect(Object.keys(partSale.error!.fields!)).toEqual(['part']);
  });

  it('is reviewed twice, and its people are told', async () => {
    await upload(id, 'ownership', pdf());
    await upload(id, 'photo', jpeg());
    const { version } = await read(id);
    expect((await mona.call('POST', `/properties/${id}/submit`, { version })).status).toBe(200);
    for (const reviewer of [dina, noha]) {
      const p = await read(id, reviewer);
      expect(p.can).toMatchObject({ review: true, reviewBlocked: null });
      const papers = p.documents.filter((d) => d.kind !== 'photo');
      const body: ReviewProperty = {
        decision: 'approve',
        version: p.version,
        checklist: { ownership: true, owner: true, licence: 'not_needed' },
        documentIds: papers.map((d) => d.id),
      };
      expect((await reviewer.call('POST', `/properties/${id}/reviews`, body)).status).toBe(200);
    }
    expect(await read(id)).toMatchObject({
      state: 'verified',
      reviews: [{ step: 2 }, { step: 1 }],
    });

    const page = async () => (await mona.call<NotificationPage>('GET', '/notifications')).data;
    const { entries, unread } = await page();
    expect(entries).toMatchObject([
      { kind: 'property.verified', read: false, recordId: id, recordName: 'DEMO Warehouse' },
    ]);
    expect(unread).toBe(1);
    const upTo = entries[0]!.id;
    expect((await mona.call('POST', '/notifications/read', { upTo })).data).toEqual({ unread: 0 });
    expect((await page()).entries[0]!.read).toBe(true);
  });

  it('changes its source with two people', async () => {
    const change = { source: 'owner', staffId: null, reason: 'DEMO reason' };
    const ask = await mona.call<{ id: string }>('POST', `/properties/${id}/source-changes`, change);
    expect(ask.status).toBe(200);
    const request = (await read(id, boss)).sourceRequest!;
    expect(request).toMatchObject({ kind: 'owner', reason: 'DEMO reason' });
    const path = `/source-changes/${request.id}/decide`;
    expect((await mona.call('POST', path, { approve: true })).code).toBe('FORBIDDEN');
    expect((await boss.call('POST', path, { approve: true })).status).toBe(200);
    expect(await read(id)).toMatchObject({ source: { kind: 'owner' }, sourceRequest: null });
  });
});

describe('input', () => {
  it('names the wrong fields', async () => {
    const bad = await post(
      mona,
      input({ name: ' ', ownerInformed: false, measures: { ...whole, areaM2: 0 } }),
    );
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.error!.fields!).sort()).toEqual([
      'measures.areaM2',
      'name',
      'ownerInformed',
    ]);
    const owner = await post(mona, input({ ownerInformed: false }));
    expect(Object.keys(owner.error!.fields!)).toEqual(['ownerInformed']);
  });

  it('needs a retry key, and adds one property for one key', async () => {
    expect((await mona.call('POST', '/properties', input())).status).toBe(422);
    const key = crypto.randomUUID();
    const [a, b] = [await post(mona, input(), key), await post(mona, input(), key)];
    expect(a.data).toEqual(b.data);
    expect((await post(mona, input({ name: 'Other' }), key)).code).toBe('KEY_REUSED');
  });

  it('filters the list and refuses an unknown state', async () => {
    const total = async (query: string) =>
      (await noha.call<{ total: number }>('GET', `/properties?${query}`)).data.total;
    expect(await total('state=verified')).toBe(1);
    expect(await total('state=draft,verified&type=factory')).toBe(2);
    expect(await total(`area=${crypto.randomUUID()}`)).toBe(0);
    expect((await noha.call('GET', '/properties?state=sold')).status).toBe(422);
    expect((await noha.call('GET', '/properties?area=x')).status).toBeLessThan(500);
  });
});

it('keeps a photo closed until it is scanned, like every other file', async () => {
  const { id } = (await post(mona, input())).data;
  api.scanner = { scan: () => Promise.reject(new ScannerUnavailable('off')) };
  await upload(id, 'photo', jpeg());
  const [photo] = (await read(id)).documents;
  expect(photo).toMatchObject({ kind: 'photo', state: 'scanning' });
  expect((await mona.call('GET', `/documents/${photo!.id}/url`)).code).toBe('DOCUMENT_NOT_READY');
});
