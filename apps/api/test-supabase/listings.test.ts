import type { Property, PropertyListings } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { camera, pdf } from '../test/files';
import { type Browser, PUBLIC, STAFF } from '../test/support';
import {
  addAuthenticator,
  addProperty,
  addStaffMember,
  api,
  browser,
  logs,
  newPhone,
} from './real';

/** On a real PostgreSQL, Storage and scanner: what a visitor may see, and when it goes away. */
async function person(role: string) {
  const phone = newPhone();
  addStaffMember(phone, role);
  const b = browser(STAFF);
  await b.login(api, phone, 'staff_login');
  await addAuthenticator(b);
  return b;
}
let noha: Browser, rima: Browser, dina: Browser;
beforeAll(async () => {
  [noha, rima] = [await person('sales_manager'), await person('sales_manager')];
  dina = await person('system_reviewer');
});

const read = async (id: string) => (await noha.call<Property>('GET', `/properties/${id}`)).data;
async function upload(id: string, kind: string, file: unknown) {
  const query = `recordType=property&recordId=${id}&kind=${kind}`;
  const sent = await noha.call<{ id: string }>('POST', `/documents/uploads?${query}`, file);
  const done = await noha.call('POST', `/documents/${sent.data.id}/finalize`);
  expect(done.status, logs.join('\n')).toBe(200);
}

describe('a listing on the real services', () => {
  it('goes public with its photo and leaves when the property is reopened', async () => {
    const { id } = (await addProperty(noha)).data;
    await upload(id, 'ownership', pdf(id));
    await upload(id, 'photo', camera(800, 600));
    const { version } = await read(id);
    expect((await noha.call('POST', `/properties/${id}/submit`, { version })).status).toBe(200);
    for (const reviewer of [dina, rima]) {
      const p = await read(id);
      const reply = await reviewer.call('POST', `/properties/${id}/reviews`, {
        decision: 'approve',
        version: p.version,
        checklist: { ownership: true, owner: true, licence: 'not_needed' },
        documentIds: p.documents.filter((d) => d.kind === 'ownership').map((d) => d.id),
      });
      expect(reply.status, logs.join('\n')).toBe(200);
    }

    const p = await read(id);
    const made = await noha.call('POST', `/properties/${id}/listings`, {
      scopeId: p.scopes[0]!.id,
    });
    expect(made.status, logs.join('\n')).toBe(200);
    const listing = async () =>
      (await noha.call<PropertyListings>('GET', `/properties/${id}/listings`)).data.listings[0]!;
    const { id: listingId, slug } = await listing();
    const documentId = p.documents.find((d) => d.kind === 'photo')!.id;
    const added = await noha.call<{ id: string }>(
      'POST',
      `/listings/${listingId}/photos?documentId=${documentId}`,
      camera(800, 600),
    );
    expect(added.status, logs.join('\n')).toBe(200);

    const visitor = browser(PUBLIC);
    const picture = () => visitor.call('GET', `/public/photos/${added.data.id}`);
    expect((await picture()).status).toBe(404);
    // BR-70: a spoken answer is enough to advertise, and gives no commission from the owner.
    const answered = await noha.call('POST', `/properties/${id}/owner-consent/record`, {
      operation: 'rent',
      answer: 'verbal',
      note: 'DEMO call',
    });
    expect(answered.status, logs.join('\n')).toBe(200);
    const publish = { version: (await listing()).version, ownerAgreed: true };
    const published = await noha.call('POST', `/listings/${listingId}/publish`, publish);
    expect(published.status, logs.join('\n')).toBe(200);
    const page = () => visitor.call('GET', `/public/listings/${slug}`);
    expect((await page()).data).toMatchObject({ available: true });
    expect((await picture()).status, logs.join('\n')).toBe(200);
    const all = await visitor.call('GET', '/public/listings?segment=industrial&minArea=100');
    expect(all.status, logs.join('\n')).toBe(200);
    expect(JSON.stringify(all.data)).not.toContain('DEMO address');

    const reopened = await noha.call('POST', `/properties/${id}/reopen`, {
      version: (await read(id)).version,
      reason: 'DEMO change',
    });
    expect(reopened.status, logs.join('\n')).toBe(200);
    expect((await page()).data).toMatchObject({ available: false });
    expect((await picture()).status).toBe(404);
  });
});
