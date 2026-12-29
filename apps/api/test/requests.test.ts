import type { Disclosure, Lead } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { addStaff, type Browser, PUBLIC, signInStaff, TestApi } from './support';

/** The rules are tested next to the SQL. Here: the shapes, the forms and who reads what. */
let api: TestApi;
let hoda: Browser;
let privacy: string;
beforeAll(async () => {
  api = await TestApi.create();
  await addStaff(api, '+201000000001', 'coordinator');
  privacy = await api.db.privacyText();
  hoda = await signInStaff(api, '+201000000001');
});

const request = (change: object = {}) => ({
  key: crypto.randomUUID(),
  name: 'DEMO Client',
  phone: '٠١٢٠٠٠٠٠٠٠١',
  privacyVersionId: privacy,
  operation: 'rent',
  segment: 'industrial',
  types: ['warehouse'],
  areas: ['10th-of-ramadan'],
  minArea: '٥٠٠',
  maxArea: null,
  budget: '5000000',
  activity: 'DEMO food storage',
  start: null,
  ...change,
});

describe('a request from the public form', () => {
  it('reaches the inbox, and the answer says nothing about the number', async () => {
    const visitor = api.browser(PUBLIC);
    const form = request();
    for (const body of [form, form, request()]) {
      const reply = await visitor.call('POST', '/public/requests', body);
      expect(reply.status, api.logs.join('\n')).toBe(200);
      expect(reply.data).toEqual({ received: true });
    }
    expect((await visitor.call('GET', '/leads')).status).toBe(401);

    const page = await hoda.call<{ leads: { id: string }[] }>('GET', '/leads');
    expect(page.status, api.logs.join('\n')).toBe(200);
    const found = await hoda.call<Lead>('GET', `/leads/${page.data.leads[0]!.id}`);
    expect(found.status, api.logs.join('\n')).toBe(200);
    expect(found.data).toMatchObject({
      kind: 'request',
      phone: '+201200000001',
      stage: 'new',
      listing: null,
      request: { types: ['مخزن'], minArea: 500, budget: '5000000' },
    });

    const note = { kind: 'call', body: 'DEMO', followUp: '2027-01-05' };
    expect((await hoda.call('POST', `/leads/${found.data.id}/activities`, note)).status).toBe(200);
    expect((await hoda.call<Lead>('GET', `/leads/${found.data.id}`)).data).toMatchObject({
      stage: 'contacted',
      nextFollowUp: '2027-01-05',
      activities: [{ kind: 'call' }],
    });
  });

  it('is refused without consent, and asks nothing of a listing that is not there', async () => {
    const visitor = api.browser(PUBLIC);
    const old = request({ privacyVersionId: crypto.randomUUID() });
    expect((await visitor.call('POST', '/public/requests', old)).code).toBe(
      'PRIVACY_CONSENT_REQUIRED',
    );
    const shown = await visitor.call<{ disclosure: Disclosure | null }>(
      'GET',
      '/public/listings/none/disclosure',
    );
    expect(shown.data).toEqual({ disclosure: null });
    const viewing = {
      key: crypto.randomUUID(),
      name: 'DEMO',
      phone: '01200000002',
      privacyVersionId: privacy,
      disclosureHash: 'x',
      priorKnowledge: null,
    };
    expect(
      (await visitor.call('POST', '/public/listings/none/viewing-requests', viewing)).status,
    ).toBe(404);
  });
});
