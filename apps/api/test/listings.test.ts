import type { Property, PropertyListings, PublicListing } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { camera, pdf } from './files';
import { addStaff, type Browser, PUBLIC, signInStaff, TestApi } from './support';

/** The rules are tested next to the SQL. Here: from a verified property to what a visitor gets. */
let api: TestApi;
let mona: Browser, dina: Browser, noha: Browser;
let areaId: string;
beforeAll(async () => {
  api = await TestApi.create();
  const people = [
    ['+201000000001', 'sales'],
    ['+201000000002', 'system_reviewer'],
    ['+201000000003', 'sales_manager'],
  ] as const;
  for (const [phone, role] of people) await addStaff(api, phone, role);
  await api.db.admin(
    `insert into app.staff_areas (staff_id, area_id)
     select s.id, a.id from app.staff s, app.areas a where a.code = '10th-of-ramadan'`,
  );
  areaId = (
    await api.db.admin<{ id: string }>(`select id from app.areas where code = '10th-of-ramadan'`)
  )[0]!.id;
  [mona, dina, noha] = (await Promise.all(people.map(([p]) => signInStaff(api, p)))) as [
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
  offers: [{ operation: 'rent', price: '9500000' }],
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

async function verified() {
  const { id } = (await post(mona, input())).data;
  await upload(id, 'ownership', pdf(id));
  await upload(id, 'photo', camera(800, 600));
  const { version } = await read(id);
  expect((await mona.call('POST', `/properties/${id}/submit`, { version })).status).toBe(200);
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
  return id;
}
const listingOf = async (id: string) =>
  (await noha.call<PropertyListings>('GET', `/properties/${id}/listings`)).data.listings[0]!;

describe('a listing, from a verified property to a visitor', () => {
  it('keeps the camera’s words out, and shows the photo only while published', async () => {
    const id = await verified();
    const p = await read(id, noha);
    const scopeId = p.scopes.find((s) => s.price)!.id;
    expect((await noha.call('POST', `/properties/${id}/listings`, { scopeId })).status).toBe(200);
    const draft = await listingOf(id);
    const documentId = p.documents.find((d) => d.kind === 'photo')!.id;
    const add = (file: unknown) =>
      noha.call<{ id: string }>(
        'POST',
        `/listings/${draft.id}/photos?documentId=${documentId}`,
        file,
      );
    expect((await add(pdf('x'))).code).toBe('FILE_TYPE_REJECTED');
    expect((await add(camera(4000, 10))).code).toBe('FILE_TYPE_REJECTED');
    const added = await add(camera(800, 600));
    expect(added.status, api.logs.join('\n')).toBe(200);
    const stored = api.files.kept.get(added.data.id)!.toString('latin1');
    expect(stored).not.toContain('SECRET');
    expect(api.files.waiting.has(added.data.id)).toBe(false);

    const visitor = api.browser(PUBLIC);
    const picture = () => visitor.call('GET', `/public/photos/${added.data.id}`);
    expect((await picture()).status).toBe(404);
    expect((await noha.call('GET', `/listing-photos/${added.data.id}`)).status).toBe(200);
    expect((await visitor.call('GET', `/listing-photos/${added.data.id}`)).status).toBe(401);

    const answered = await noha.call('POST', `/properties/${id}/owner-consent/record`, {
      operation: 'rent',
      answer: 'verbal',
      note: 'DEMO call',
    });
    expect(answered.status, api.logs.join('\n')).toBe(200);
    const { version } = await listingOf(id);
    const publish = { version, ownerAgreed: true };
    expect((await noha.call('POST', `/listings/${draft.id}/publish`, publish)).status).toBe(200);
    expect((await picture()).status).toBe(200);

    const page = await visitor.call<{ listings: PublicListing[] }>(
      'GET',
      '/public/listings?segment=industrial&operation=rent&maxArea=nonsense',
    );
    const found = page.data.listings.find((l) => l.slug === draft.slug)!;
    expect(found).toMatchObject({ price: '9500000', areaM2: 400.25, photos: [{ width: 800 }] });
    const answers = JSON.stringify([
      page.data,
      (await visitor.call('GET', `/public/listings/${draft.slug}`)).data,
    ]);
    for (const secret of ['DEMO address', 'DEMO 1', 'DEMO Owner', '1100000001', 'DEMO Warehouse']) {
      expect(answers).not.toContain(secret);
    }
    expect((await visitor.call('GET', '/public/counts')).data).toEqual({ industrial: 1 });

    await noha.call('POST', `/listings/${draft.id}/pause`);
    expect((await picture()).status).toBe(404);
    expect((await visitor.call('GET', `/public/listings/${draft.slug}`)).data).toMatchObject({
      available: false,
    });
    expect((await visitor.call('GET', '/public/listings/nothing')).status).toBe(404);
  });
});
