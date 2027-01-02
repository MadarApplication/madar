import type { PropertyListings, Property } from '@madar/contracts';
import type { ClientRequest, ClientViewing, LeadViewings } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { camera, pdf } from './files';
import { addStaff, type Browser, PUBLIC, signInStaff, STAFF, TestApi, testEnv } from './support';

/** The client portal: a time offered by staff, chosen, cancelled, and nothing of anyone else's. */
const CLIENT = '+201200000011';
const STRANGER = '+201200000012';
const NOTE = 'DEMO internal note';

let api: TestApi;
let mona: Browser, dina: Browser, noha: Browser, hoda: Browser;
let areaId: string;
let privacy: string;
let listingRef: string;
let leadId: string;
let client: Browser, stranger: Browser;

beforeAll(async () => {
  api = await TestApi.create({ ...testEnv, PORTALS: 'on' });
  const people = [
    ['+201000000001', 'sales'],
    ['+201000000002', 'system_reviewer'],
    ['+201000000003', 'sales_manager'],
    ['+201000000004', 'coordinator'],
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
  [mona, dina, noha, hoda] = (await Promise.all(people.map(([p]) => signInStaff(api, p)))) as [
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
  listingRef = await published();

  leadId = await enter('DEMO Client', CLIENT, listingRef);
  await enter('DEMO Stranger', STRANGER, null);
  client = api.browser(PUBLIC);
  await client.login(api, CLIENT, 'customer_login', privacy);
  stranger = api.browser(PUBLIC);
  await stranger.login(api, STRANGER, 'customer_login', privacy);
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

async function published() {
  const id = await verified();
  const p = await read(id, noha);
  const scopeId = p.scopes.find((s) => s.price)!.id;
  await noha.call('POST', `/properties/${id}/listings`, { scopeId });
  const draft = await listingOf(id);
  const documentId = p.documents.find((d) => d.kind === 'photo')!.id;
  await noha.call(
    'POST',
    `/listings/${draft.id}/photos?documentId=${documentId}`,
    camera(800, 600),
  );
  await noha.call('POST', `/properties/${id}/owner-consent/record`, {
    operation: 'rent',
    answer: 'verbal',
    note: 'DEMO call',
  });
  const { version } = await listingOf(id);
  const reply = await noha.call('POST', `/listings/${draft.id}/publish`, {
    version,
    ownerAgreed: true,
  });
  expect(reply.status, api.logs.join('\n')).toBe(200);
  return (await listingOf(id)).refNo;
}

/** A request taken by phone, and qualified. */
async function enter(name: string, phone: string, ref: string | null) {
  const made = await hoda.call<{ id: string }>('POST', '/leads', {
    name,
    phone,
    source: 'phone',
    informed: true,
    listingRef: ref,
    operation: 'rent',
    segment: 'industrial',
    types: [],
    areas: ['10th-of-ramadan'],
    minArea: null,
    maxArea: null,
    budget: '12345600',
    activity: `DEMO activity of ${name}`,
    start: null,
  });
  expect(made.status, api.logs.join('\n')).toBe(200);
  const { id } = made.data;
  await hoda.call('POST', `/leads/${id}/activities`, { kind: 'call', body: NOTE, followUp: null });
  const [row] = await api.db.admin<{ version: number }>(
    'select version from app.leads where id = $1',
    [id],
  );
  const qualified = await hoda.call('POST', `/leads/${id}/qualify`, {
    version: row!.version,
    note: null,
  });
  expect(qualified.status, api.logs.join('\n')).toBe(200);
  return id;
}

interface Portal {
  requests: ClientRequest[];
  viewings: ClientViewing[];
}
const portal = async (b: Browser) => {
  const reply = await b.call<Portal>('GET', '/client/portal');
  expect(reply.status, api.logs.join('\n')).toBe(200);
  return reply.data;
};
const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);
const offer = (by: Browser, lead = leadId) =>
  by.call('POST', `/leads/${lead}/viewing-times`, {
    times: [
      { date: day(3), time: '11:00' },
      { date: day(4), time: '13:30' },
    ],
    meetingPoint: 'DEMO gate one',
  });

describe('the client portal', () => {
  it('shows a person their own request, and nothing internal or of anyone else', async () => {
    const mine = await portal(client);
    expect(mine.requests).toHaveLength(1);
    expect(mine.requests[0]).toMatchObject({
      id: leadId,
      status: 'ready',
      ownerSees: { source: 'phone' },
      proposal: null,
      canAskTime: true,
    });
    const text = JSON.stringify(mine);
    for (const secret of [NOTE, 'DEMO Stranger', 'DEMO Owner', 'DEMO address', 'DEMO Warehouse']) {
      expect(text).not.toContain(secret);
    }
    const theirs = await portal(stranger);
    expect(theirs.requests.map((r) => r.id)).not.toContain(leadId);
    // A general request has no owner to see it.
    expect(theirs.requests[0]!.ownerSees).toBeNull();
    expect((await api.browser(PUBLIC).call('GET', '/client/portal')).status).toBe(401);
    expect((await hoda.call('GET', '/client/portal')).status).toBe(404);
  });

  it('lets them ask for a time once, and tells the team', async () => {
    const ask = () => client.call('POST', `/client/requests/${leadId}/ask-time`);
    expect((await stranger.call('POST', `/client/requests/${leadId}/ask-time`)).status).toBe(404);
    expect((await ask()).status, api.logs.join('\n')).toBe(200);
    expect((await ask()).code).toBe('LEAD_WRONG_STAGE');
    expect((await portal(client)).requests[0]).toMatchObject({
      canAskTime: false,
      askedTime: true,
    });
    const [told] = await api.db.admin<{ n: string }>(
      `select count(*) as n from app.notifications where kind = 'viewing.time_asked'`,
    );
    expect(Number(told!.n)).toBeGreaterThan(0);
  });

  it('makes the viewing from the time they choose, and gives the code to them only', async () => {
    expect((await offer(hoda)).status, api.logs.join('\n')).toBe(200);
    const proposal = (await portal(client)).requests[0]!.proposal!;
    expect(proposal.times).toHaveLength(2);
    const choose = (b: Browser, startsAt: string) =>
      b.call('POST', `/client/proposals/${proposal.id}/choose`, { startsAt });

    expect((await choose(stranger, proposal.times[0]!)).status).toBe(404);
    expect((await choose(client, new Date(Date.now() + 9e8).toISOString())).code).toBe(
      'SLOT_UNAVAILABLE',
    );
    expect((await choose(client, proposal.times[1]!)).status, api.logs.join('\n')).toBe(200);
    expect((await choose(client, proposal.times[0]!)).code).toBe('SLOT_UNAVAILABLE');

    const mine = await portal(client);
    expect(mine.requests[0]).toMatchObject({ status: 'viewing', proposal: null });
    const [viewing] = mine.viewings;
    expect(viewing).toMatchObject({
      state: 'scheduled',
      meetingPoint: 'DEMO gate one',
      canCancel: true,
    });
    expect(Date.parse(viewing!.startsAt)).toBe(Date.parse(proposal.times[1]!));
    expect(viewing!.code).toMatch(/^\d{6}$/);
    expect((await portal(stranger)).viewings).toEqual([]);

    const staffSees = await hoda.call<LeadViewings>('GET', `/leads/${leadId}/viewings`);
    expect(staffSees.data.viewings).toHaveLength(1);
    expect(staffSees.data.proposal).toBeNull();
    expect(JSON.stringify(staffSees.data)).not.toContain(viewing!.code!);
    const audit = await api.db.admin(`select * from app.audit_log`);
    expect(JSON.stringify(audit)).not.toContain(viewing!.code!);
  });

  it('lets them cancel their own viewing only, and the request waits for a time again', async () => {
    const [viewing] = (await portal(client)).viewings;
    const cancel = (b: Browser, version: number) =>
      b.call('POST', `/client/viewings/${viewing!.id}/cancel`, { version });
    expect((await cancel(stranger, viewing!.version)).status).toBe(404);
    expect((await cancel(client, viewing!.version + 5)).code).toBe('STALE_VERSION');
    expect((await cancel(client, viewing!.version)).status, api.logs.join('\n')).toBe(200);
    expect((await cancel(client, viewing!.version + 1)).code).toBe('VIEWING_NOT_OPEN');
    const mine = await portal(client);
    expect(mine.viewings[0]).toMatchObject({ state: 'cancelled', code: null, canCancel: false });
    expect(mine.requests[0]).toMatchObject({ status: 'ready', canAskTime: true });
    // Cancelling and asking for another time is one journey (spec 2.2), also on the same day.
    const ask = () => client.call('POST', `/client/requests/${leadId}/ask-time`);
    expect((await ask()).status, api.logs.join('\n')).toBe(200);
    expect((await ask()).code).toBe('LEAD_WRONG_STAGE');
  });

  it('withdraws offered times when staff set the viewing themselves', async () => {
    await offer(hoda);
    const set = await hoda.call('POST', `/leads/${leadId}/viewings`, {
      date: day(5),
      time: '10:00',
      meetingPoint: 'DEMO gate two',
      listingRef: null,
    });
    expect(set.status, api.logs.join('\n')).toBe(200);
    expect((await portal(client)).requests[0]!.proposal).toBeNull();
    // A general request is not offered times: staff tie it to a listing themselves.
    const general = (await portal(stranger)).requests[0]!;
    expect((await offer(hoda, general.id)).code).toBe('UNAVAILABLE');
  });
});

describe('with the portals switched off', () => {
  it('has no portal route at all, on either site', async () => {
    const off = await TestApi.create();
    const reference = await off.browser(PUBLIC).call('GET', '/reference');
    expect(reference.data).toMatchObject({ portals: false });
    const id = crypto.randomUUID();
    for (const [origin, method, path] of [
      [PUBLIC, 'GET', '/client/portal'],
      [PUBLIC, 'POST', `/client/requests/${id}/ask-time`],
      [STAFF, 'POST', `/leads/${id}/viewing-times`],
    ] as const) {
      const body = path.endsWith('times')
        ? { times: [{ date: day(2), time: '10:00' }], meetingPoint: 'DEMO gate' }
        : undefined;
      expect((await off.browser(origin).call(method, path, body)).status, path).toBe(404);
    }
  });
});
