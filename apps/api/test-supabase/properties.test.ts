import type { Property } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { pdf } from '../test/files';
import { type Browser, STAFF } from '../test/support';
import {
  addAuthenticator,
  addProperty,
  addStaffMember,
  api,
  browser,
  logs,
  newPhone,
  sql,
} from './real';

/** What only a real Postgres behind the Data API shows: argument types, and people at the same time. */
async function person(role: string) {
  const phone = newPhone();
  addStaffMember(phone, role);
  const b = browser(STAFF);
  await b.login(api, phone, 'staff_login');
  await addAuthenticator(b);
  return b;
}
let mona: Browser, noha: Browser, ramy: Browser, dina: Browser, sara: Browser;
beforeAll(async () => {
  mona = await person('sales');
  [noha, ramy] = [await person('sales_manager'), await person('sales_manager')];
  [dina, sara] = [await person('system_reviewer'), await person('system_reviewer')];
});

const read = async (id: string, b = noha) =>
  (await b.call<Property>('GET', `/properties/${id}`)).data;
async function submitted() {
  const added = await addProperty(noha);
  expect(added.status, logs.join('\n')).toBe(200);
  const { id } = added.data;
  const query = `recordType=property&recordId=${id}&kind=ownership`;
  const sent = await noha.call<{ id: string }>('POST', `/documents/uploads?${query}`, pdf(id));
  await noha.call('POST', `/documents/${sent.data.id}/finalize`);
  const { version } = await read(id);
  expect((await noha.call('POST', `/properties/${id}/submit`, { version })).status).toBe(200);
  return id;
}
const approval = async (id: string) => {
  const p = await read(id);
  return {
    decision: 'approve',
    version: p.version,
    checklist: { ownership: true, owner: true, licence: 'not_needed' },
    documentIds: p.documents.filter((d) => d.state === 'available').map((d) => d.id),
  };
};
const codes = (replies: { code: string | undefined }[]) =>
  replies.map((r) => r.code ?? 'ok').sort();

describe('several people at the same time', () => {
  it('approves a review once', async () => {
    const id = await submitted();
    const body = await approval(id);
    const both = await Promise.all(
      [dina, sara].map((b) => b.call('POST', `/properties/${id}/reviews`, body)),
    );
    // The slower one hears that the page is old, or that the second review is not theirs.
    expect(codes(both).filter((code) => code === 'ok')).toHaveLength(1);
    expect(await read(id)).toMatchObject({ state: 'second_review', reviews: [{ step: 1 }] });
  });

  it('never approves facts that changed a moment before', async () => {
    const id = await submitted();
    const body = await approval(id);
    const { version } = body;
    const [review, reopened] = await Promise.all([
      dina.call('POST', `/properties/${id}/reviews`, body),
      noha.call('POST', `/properties/${id}/reopen`, { version, reason: 'DEMO typo' }),
    ]);
    expect(codes([review, reopened])).toEqual(['STALE_VERSION', 'ok']);
  });

  it('adds one property when the form is sent twice at once', async () => {
    const key = crypto.randomUUID();
    const both = await Promise.all([addProperty(noha, key), addProperty(noha, key)]);
    expect(codes(both)).toEqual(['ok', 'ok']);
    expect(both[0].data.id).toBe(both[1].data.id);
  });
});

describe('through the Data API', () => {
  it('passes lists, filters and parts as they are', async () => {
    const id = await submitted();
    const query =
      'state=first_review,second_review&type=warehouse,factory&q=DEMO&sort=size&size=100';
    const page = await noha.call<{ properties: { id: string }[] }>('GET', `/properties?${query}`);
    expect(page.status, logs.join('\n')).toBe(200);
    expect(page.data.properties.map((p) => p.id)).toContain(id);
    const waiting = await dina.call<{ properties: { id: string }[] }>(
      'GET',
      '/properties?waiting=1&size=100',
    );
    expect(waiting.data.properties.map((p) => p.id)).toContain(id);

    const p = await read(id);
    await noha.call('POST', `/properties/${id}/reopen`, {
      version: p.version,
      reason: 'DEMO parts',
    });
    const whole = {
      areaM2: 200,
      heightM: null,
      powerKva: null,
      loadingDoors: null,
      frontageM: null,
    };
    const parts = await noha.call('PUT', `/properties/${id}/components`, {
      version: (await read(id)).version,
      components: [
        { ...whole, id: p.components[0]!.id, name: 'A', kind: 'building' },
        { ...whole, id: null, name: 'B', kind: 'building' },
      ],
      facilities: [{ name: 'DEMO yard', capacity: null, usageRight: 'DEMO shared' }],
    });
    expect(parts.status, logs.join('\n')).toBe(200);
    expect(await read(id)).toMatchObject({
      components: [{ name: 'A' }, { name: 'B' }],
      facilities: [{ name: 'DEMO yard', usageRight: 'DEMO shared' }],
      location: { lat: 30.3, lng: 31.7 },
    });
  });

  it('keeps an area away from someone who does not cover it', async () => {
    const { id } = (await addProperty(noha)).data;
    // Mona was given no area.
    expect((await mona.call('GET', `/properties/${id}`)).status).toBe(404);
    expect((await addProperty(mona)).code).toBe('FORBIDDEN');
  });

  it('T19, T23: shows no table of properties to a staff member who goes around our API', () => {
    // The tables live in a schema the Data API does not serve, and nobody was granted anything on them.
    expect(() => sql(`set role authenticated; select 1 from app.property_private;`)).toThrow();
    expect(() => sql(`set role authenticated; select 1 from app.property_reviews;`)).toThrow();
  });
});
