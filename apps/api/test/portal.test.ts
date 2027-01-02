import type { PropertyListings, Property } from '@madar/contracts';
import type {
  Disputes,
  OwnerDisputes,
  ClientRequest,
  ClientViewing,
  LeadViewings,
  OwnerPortal,
  OwnerSiteAccess,
} from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { camera, pdf } from './files';
import { addStaff, type Browser, PUBLIC, signInStaff, STAFF, TestApi, testEnv } from './support';

/** The client portal: a time offered by staff, chosen, cancelled, and nothing of anyone else's. */
const CLIENT = '+201200000011';
const STRANGER = '+201200000012';
/** The number written on the property. */
const OWNER = '+201100000001';
const RELEASED = 'DEMO packaging';
const NOTE = 'DEMO internal note';

let api: TestApi;
let mona: Browser, dina: Browser, noha: Browser, hoda: Browser, adel: Browser;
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
    ['+201000000005', 'executive'],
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
  [mona, dina, noha, hoda, adel] = (await Promise.all(
    people.map(([p]) => signInStaff(api, p)),
  )) as [Browser, Browser, Browser, Browser, Browser];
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
const clientPortalOf = async (b: Browser) => {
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
    const mine = await clientPortalOf(client);
    expect(mine.requests).toHaveLength(1);
    expect(mine.requests[0]).toMatchObject({
      id: leadId,
      status: 'ready',
      // Nothing is told to an owner until staff write it.
      ownerSees: null,
      proposal: null,
      canAskTime: true,
    });
    const text = JSON.stringify(mine);
    for (const secret of [NOTE, 'DEMO Stranger', 'DEMO Owner', 'DEMO address', 'DEMO Warehouse']) {
      expect(text).not.toContain(secret);
    }
    const theirs = await clientPortalOf(stranger);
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
    expect((await clientPortalOf(client)).requests[0]).toMatchObject({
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
    const proposal = (await clientPortalOf(client)).requests[0]!.proposal!;
    expect(proposal.times).toHaveLength(2);
    const choose = (b: Browser, startsAt: string) =>
      b.call('POST', `/client/proposals/${proposal.id}/choose`, { startsAt });

    expect((await choose(stranger, proposal.times[0]!)).status).toBe(404);
    expect((await choose(client, new Date(Date.now() + 9e8).toISOString())).code).toBe(
      'SLOT_UNAVAILABLE',
    );
    expect((await choose(client, proposal.times[1]!)).status, api.logs.join('\n')).toBe(200);
    expect((await choose(client, proposal.times[0]!)).code).toBe('SLOT_UNAVAILABLE');

    const mine = await clientPortalOf(client);
    expect(mine.requests[0]).toMatchObject({ status: 'viewing', proposal: null });
    const [viewing] = mine.viewings;
    expect(viewing).toMatchObject({
      state: 'scheduled',
      meetingPoint: 'DEMO gate one',
      canCancel: true,
    });
    expect(Date.parse(viewing!.startsAt)).toBe(Date.parse(proposal.times[1]!));
    expect(viewing!.code).toMatch(/^\d{6}$/);
    expect((await clientPortalOf(stranger)).viewings).toEqual([]);

    const staffSees = await hoda.call<LeadViewings>('GET', `/leads/${leadId}/viewings`);
    expect(staffSees.data.viewings).toHaveLength(1);
    expect(staffSees.data.proposal).toBeNull();
    expect(JSON.stringify(staffSees.data)).not.toContain(viewing!.code!);
    const audit = await api.db.admin(`select * from app.audit_log`);
    expect(JSON.stringify(audit)).not.toContain(viewing!.code!);
  });

  it('lets them cancel their own viewing only, and the request waits for a time again', async () => {
    const [viewing] = (await clientPortalOf(client)).viewings;
    const cancel = (b: Browser, version: number) =>
      b.call('POST', `/client/viewings/${viewing!.id}/cancel`, { version });
    expect((await cancel(stranger, viewing!.version)).status).toBe(404);
    expect((await cancel(client, viewing!.version + 5)).code).toBe('STALE_VERSION');
    expect((await cancel(client, viewing!.version)).status, api.logs.join('\n')).toBe(200);
    expect((await cancel(client, viewing!.version + 1)).code).toBe('VIEWING_NOT_OPEN');
    const mine = await clientPortalOf(client);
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
    expect((await clientPortalOf(client)).requests[0]!.proposal).toBeNull();
    // A general request is not offered times: staff tie it to a listing themselves.
    const general = (await clientPortalOf(stranger)).requests[0]!;
    expect((await offer(hoda, general.id)).code).toBe('UNAVAILABLE');
  });
});

describe('the owner portal', () => {
  let owner: Browser;
  const mine = async (b: Browser = owner) => {
    const reply = await b.call<OwnerPortal>('GET', '/owner/portal');
    expect(reply.status, api.logs.join('\n')).toBe(200);
    return reply.data;
  };
  const release = (activity: string) =>
    hoda.call('POST', `/leads/${leadId}/owner-release`, { clientType: 'company', activity });
  const send = (b: Browser, ahead = 6) =>
    b.call('POST', `/owner/leads/${leadId}/times`, {
      times: [{ date: day(ahead), time: '12:00' }],
    });

  beforeAll(async () => {
    owner = api.browser(PUBLIC);
    await owner.login(api, OWNER, 'customer_login', privacy);
    // The signed paper that an agreement rests on. Recording one is tested with consent.
    await api.db.admin(
      `insert into app.agreements (property_id, operation, owner_phone, rate, ends_at, document_id)
       select d.property_id, 'rent', $1, 1, now() + interval '1 year', d.id
       from app.documents d where d.kind = 'ownership' limit 1`,
      [OWNER],
    );
  });

  it('shows an owner their verified properties, and nothing to anyone else', async () => {
    // A second property under the same number, not yet through the reviews.
    const draft = await post(mona, input({ plot: 'DEMO 2', address: 'DEMO other address' }));
    expect(draft.status, api.logs.join('\n')).toBe(200);
    const portal = await mine();
    expect(portal.properties).toHaveLength(1);
    expect(portal.properties[0]!.offers[0]).toMatchObject({ state: 'published', shared: false });
    expect(portal.requests).toEqual([]);
    expect(portal.agreements).toHaveLength(1);
    // BR-28: a second offer on the same parts makes the two alternatives of one another.
    await api.db.admin(
      `with s as (insert into app.scopes (property_id, operation, whole)
         select property_id, 'sale', true from app.scopes where ref_no = $1 returning id, property_id)
       insert into app.scope_components (scope_id, component_id, property_id)
       select s.id, c.id, s.property_id from s join app.components c on c.property_id = s.property_id`,
      [portal.properties[0]!.offers[0]!.refNo],
    );
    const offers = (await mine()).properties[0]!.offers;
    expect(offers.map((o) => o.shared)).toEqual([true, true]);
    expect(await mine(stranger)).toEqual({
      properties: [],
      requests: [],
      protections: [],
      agreements: [],
    });
    expect((await api.browser(PUBLIC).call('GET', '/owner/portal')).status).toBe(401);
    expect((await hoda.call('GET', '/owner/portal')).status).toBe(404);
  });

  it('shows a request only as staff released it, with no name, number, budget or own words', async () => {
    expect((await send(owner)).status).toBe(404);
    for (const number of ['DEMO 0100 123 4567', 'DEMO ٠١٠-٠١٢٣-٤٥٦٧']) {
      expect((await release(number)).status, number).toBe(422);
    }
    expect((await release(RELEASED)).status, api.logs.join('\n')).toBe(200);
    const portal = await mine();
    expect(portal.requests).toEqual([
      expect.objectContaining({
        id: leadId,
        clientType: 'company',
        activity: RELEASED,
        source: 'phone',
        stage: 'viewing_set',
        canSendTimes: false,
      }),
    ]);
    const text = JSON.stringify(portal);
    for (const secret of ['DEMO Client', CLIENT, '1200000011', '12345600', 'DEMO activity', NOTE]) {
      expect(text).not.toContain(secret);
    }
    const [viewing] = (await clientPortalOf(client)).viewings.filter(
      (v) => v.state === 'scheduled',
    );
    expect(text).not.toContain(viewing!.code!);
    expect((await clientPortalOf(client)).requests[0]!.ownerSees).toEqual({
      clientType: 'company',
      activity: RELEASED,
      source: 'phone',
    });
  });

  it('takes times from the owner, which staff then offer to the client', async () => {
    const [viewing] = (await clientPortalOf(client)).viewings.filter(
      (v) => v.state === 'scheduled',
    );
    await client.call('POST', `/client/viewings/${viewing!.id}/cancel`, {
      version: viewing!.version,
    });
    expect((await send(stranger)).status).toBe(404);
    expect((await send(owner)).status, api.logs.join('\n')).toBe(200);
    expect((await send(owner)).code).toBe('LEAD_WRONG_STAGE');
    expect((await mine()).requests[0]).toMatchObject({ canSendTimes: false });
    // Nothing reaches the client until staff add the place and offer the times.
    expect((await clientPortalOf(client)).requests[0]!.proposal).toBeNull();
    const staffSees = await hoda.call<LeadViewings>('GET', `/leads/${leadId}/viewings`);
    expect(staffSees.data.ownerTimes).toHaveLength(1);
    expect(staffSees.data.release).toEqual({ clientType: 'company', activity: RELEASED });
    await offer(hoda);
    expect((await mine()).requests[0]!.sentTimes).toBeNull();
    const proposal = (await clientPortalOf(client)).requests[0]!.proposal!;
    await client.call('POST', `/client/proposals/${proposal.id}/choose`, {
      startsAt: proposal.times[0]!,
    });
  });

  it('takes one answer after an attended viewing, and makes no deal of it', async () => {
    const [viewing] = (await clientPortalOf(client)).viewings.filter(
      (v) => v.state === 'scheduled',
    );
    const answer = (b: Browser) =>
      b.call('POST', `/owner/viewings/${viewing!.id}/feedback`, { answer: 'agreed_initially' });
    expect((await answer(owner)).code).toBe('LEAD_WRONG_STAGE');
    await api.db.admin(
      `update app.viewings set starts_at = now() - interval '1 hour' where id = $1`,
      [viewing!.id],
    );
    // No attendance without the client's acknowledgment (BR-16). This database publishes no
    // commission policy, so there is no text to show: the waiting one is written here.
    await api.db.admin(
      `insert into app.acknowledgments (lead_id, state, body, shown, phone)
       values ($1, 'pending', 'DEMO disclosure', '{}', $2)`,
      [leadId, CLIENT],
    );
    const ack = await hoda.call('POST', `/leads/${leadId}/acknowledgment/complete`, {
      method: 'paper',
      note: 'DEMO signed paper',
    });
    expect(ack.status, api.logs.join('\n')).toBe(200);
    const attended = await hoda.call('POST', `/viewings/${viewing!.id}/attendance`, {
      code: viewing!.code,
    });
    expect(attended.status, api.logs.join('\n')).toBe(200);
    expect((await answer(stranger)).status).toBe(404);
    expect((await answer(owner)).status, api.logs.join('\n')).toBe(200);
    expect((await answer(owner)).code).toBe('ALREADY_REQUESTED');
    const portal = await mine();
    expect(portal.requests[0]).toMatchObject({
      stage: 'viewed',
      viewing: { state: 'attended', answer: 'agreed_initially' },
    });
    expect(portal.protections).toEqual([expect.objectContaining({ state: 'active', deal: null })]);
    const deals = await api.db.admin(`select 1 from app.deals`);
    expect(deals).toEqual([]);
  });

  it('lists a protected client once, also after a late acknowledgment', async () => {
    // The first protection lapsed unanswered and a second one started when it was completed.
    await api.db.admin(
      `insert into app.protections (contact_id, property_id, lead_id, starts_at, months,
         provisional_until, ends_at, state)
       select contact_id, property_id, lead_id, starts_at - interval '30 days', months,
         provisional_until - interval '30 days', ends_at - interval '30 days', 'expired'
       from app.protections where lead_id = $1`,
      [leadId],
    );
    const { protections } = await mine();
    expect(protections.map((p) => p.state)).toEqual(['active']);
  });

  it('keeps one person as client and owner, and puts what owners were told in the copy', async () => {
    await enter('DEMO Owner', OWNER, null);
    expect((await clientPortalOf(owner)).requests).toHaveLength(1);
    expect((await mine()).properties).toHaveLength(1);
    const copy = await client.call<{ sharedWithOwners: unknown }>('GET', '/me/data');
    expect(copy.status, api.logs.join('\n')).toBe(200);
    expect(copy.data.sharedWithOwners).toEqual([
      expect.objectContaining({ clientType: 'company', activity: RELEASED }),
    ]);
  });

  const disputesOf = async (b: Browser) => {
    const reply = await b.call<OwnerDisputes>('GET', '/owner/disputes');
    expect(reply.status, api.logs.join('\n')).toBe(200);
    return reply.data;
  };
  const staffList = async (b: Browser = adel) => {
    const reply = await b.call<Disputes>('GET', '/disputes');
    expect(reply.status, api.logs.join('\n')).toBe(200);
    return reply.data;
  };
  const requestNo = async () =>
    (
      await api.db.admin<{ ref_no: string }>('select ref_no from app.leads where id = $1', [leadId])
    )[0]!.ref_no;
  const reason = 'DEMO staff reason';

  it('takes one objection from the owner of the property, and staff decide it', async () => {
    const ref = await requestNo();
    const object = (b: Browser, text = 'DEMO we knew them') =>
      b.call('POST', `/owner/protections/${ref}/objection`, { reason: text });
    expect((await object(client)).status).toBe(404);
    expect((await object(owner, 'x')).status).toBe(422);
    expect((await object(owner)).status, api.logs.join('\n')).toBe(200);
    expect((await object(owner)).code).toBe('ALREADY_SENT');

    const [objection] = (await staffList()).objections;
    expect(objection).toMatchObject({ state: 'open', requestNo: ref, client: 'DEMO Client' });
    const [held] = await api.db.admin<{ blockers: string[] }>(
      `select app.erasure_blockers(id) as blockers from app.contacts where phone_e164 = $1`,
      [CLIENT],
    );
    expect(held!.blockers).toContain('OPEN_OBJECTION');
    expect((await mona.call('GET', '/disputes')).status).toBe(403);
    const decide = (b: Browser) =>
      b.call('POST', `/objections/${objection!.id}/decide`, { remove: false, reason });
    expect((await decide(hoda)).code).toBe('FORBIDDEN');
    expect((await decide(adel)).status, api.logs.join('\n')).toBe(200);
    expect((await decide(adel)).code).toBe('ALREADY_DECIDED');
    const theirs = await disputesOf(owner);
    expect(theirs.objections).toMatchObject([{ refNo: ref, state: 'kept' }]);
    // Why it was decided may say who the client is.
    expect(JSON.stringify(theirs)).not.toContain(reason);
    expect((await mine()).protections).toHaveLength(1);
  });

  it('takes a report of an outside sale, which opens nothing by itself', async () => {
    const [property] = (await mine()).properties;
    const report = (b: Browser) =>
      b.call('POST', `/owner/properties/${property!.id}/completion-report`, {
        details: 'DEMO sold to a neighbour',
      });
    expect((await report(client)).status).toBe(404);
    expect((await report(owner)).status, api.logs.join('\n')).toBe(200);
    expect((await report(owner)).code).toBe('ALREADY_SENT');
    expect((await disputesOf(owner)).reports).toMatchObject([{ state: 'received' }]);
    const list = await staffList(hoda);
    expect(list.claims).toEqual([]);
    expect(list.reports[0]!.requests).toContainEqual({
      requestNo: await requestNo(),
      client: 'DEMO Client',
    });
  });

  it('opens a claim by hand with what was on record, once per request', async () => {
    const [report] = (await staffList()).reports;
    const open = async (b: Browser, reportId: string | null) =>
      b.call('POST', '/claims', { requestNo: await requestNo(), reportId, reason });
    expect((await open(mona, report!.id)).code).toBe('FORBIDDEN');
    expect((await open(hoda, report!.id)).status, api.logs.join('\n')).toBe(200);
    expect((await open(hoda, null)).code).toBe('CLAIM_OPEN');
    const list = await staffList(hoda);
    expect(list.reports).toEqual([]);
    const [claim] = list.claims;
    expect(claim).toMatchObject({ state: 'open', fromReport: true, canWithdraw: false });
    expect(claim!.evidence.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['acknowledgment', 'attendance']),
    );
    expect((await disputesOf(owner)).reports).toMatchObject([{ state: 'reviewed' }]);
    const [blocked] = await api.db.admin<{ blockers: string[] }>(
      `select app.erasure_blockers(id) as blockers from app.contacts where phone_e164 = $1`,
      [CLIENT],
    );
    expect(blocked!.blockers).toContain('OPEN_CLAIM');

    // A later report with nothing in it is closed without a claim, once.
    const [property] = (await mine()).properties;
    const again = await owner.call('POST', `/owner/properties/${property!.id}/completion-report`, {
      details: 'DEMO second report',
    });
    expect(again.status, api.logs.join('\n')).toBe(200);
    const [second] = (await staffList(hoda)).reports;
    const close = () => hoda.call('POST', `/completion-reports/${second!.id}/close`, { reason });
    expect((await close()).status).toBe(200);
    expect((await close()).code).toBe('ALREADY_DECIDED');
    expect((await staffList(hoda)).reports).toEqual([]);
  });

  it('tells the owner who the client is only under an agreement with that clause (BR-63)', async () => {
    const [claim] = (await staffList()).claims;
    const reveal = (b: Browser) => b.call('POST', `/claims/${claim!.id}/reveal-identity`);
    // Before: nothing the owner is answered with says who.
    const before = JSON.stringify([await mine(), await disputesOf(owner)]);
    expect(before).not.toContain('DEMO Client');
    expect(before).not.toContain(CLIENT.slice(3));
    expect((await reveal(hoda)).code).toBe('FORBIDDEN');
    // The agreement on file is a signed paper, which the system does not read.
    expect(claim!.clause).toBe(false);
    expect((await reveal(adel)).code).toBe('NO_IDENTITY_CLAUSE');

    await api.db.admin(
      `insert into app.content_versions (kind, version_no, body_ar, identity_clause)
       values ('owner_consent', 9, 'DEMO text with the clause', true)`,
    );
    await api.db.admin(
      `with c as (
         insert into app.owner_consents (property_id, operation, phone, state, body, staff_id)
         select l.property_id, 'sale', $1, 'verbal', 'DEMO text with the clause',
           (select id from app.staff limit 1)
         from app.leads l where l.id = $2 returning id, property_id)
       insert into app.agreements (property_id, operation, owner_phone, rate, ends_at, consent_id)
       select property_id, 'sale', $1, 1, now() + interval '1 year', id from c`,
      [OWNER, leadId],
    );
    expect((await staffList()).claims[0]!.clause).toBe(true);
    expect((await reveal(adel)).status, api.logs.join('\n')).toBe(200);
    expect((await reveal(adel)).status).toBe(200);

    expect((await disputesOf(owner)).reveals).toMatchObject([
      { name: 'DEMO Client', phone: CLIENT },
    ]);
    expect((await disputesOf(stranger)).reveals).toEqual([]);
    expect((await clientPortalOf(client)).requests[0]!.identityRevealedAt).not.toBeNull();
    const copy = await client.call<{ identityRevealedToOwners: unknown[] }>('GET', '/me/data');
    expect(copy.data.identityRevealedToOwners).toHaveLength(1);
  });

  it('lets a claim be withdrawn by someone else, and the reveal goes with it', async () => {
    const openAgain = async () =>
      adel.call<{ id: string }>('POST', '/claims', {
        requestNo: await requestNo(),
        reportId: null,
        reason,
      });
    expect((await openAgain()).code).toBe('CLAIM_OPEN');
    const [claim] = (await staffList()).claims;
    const withdraw = (b: Browser) => b.call('POST', `/claims/${claim!.id}/withdraw`, { reason });
    expect((await withdraw(hoda)).code).toBe('FORBIDDEN');
    expect((await withdraw(adel)).status, api.logs.join('\n')).toBe(200);
    expect((await disputesOf(owner)).reveals).toEqual([]);
    const again = await openAgain();
    expect(again.status, api.logs.join('\n')).toBe(200);
    const own = await adel.call('POST', `/claims/${again.data.id}/withdraw`, { reason });
    expect(own.code).toBe('SAME_PERSON');
    expect((await adel.call('POST', `/claims/${again.data.id}/reveal-identity`)).status).toBe(200);
  });

  it('protects nobody again after an objection is upheld', async () => {
    const id = await enter('DEMO Third', '+201200000013', listingRef);
    const [lead] = await api.db.admin<{ ref_no: string; contact_id: string; property_id: string }>(
      'select ref_no, contact_id, property_id from app.leads where id = $1',
      [id],
    );
    const sent = await owner.call('POST', `/owner/protections/${lead!.ref_no}/objection`, {
      reason: 'DEMO we knew them',
    });
    expect(sent.status, api.logs.join('\n')).toBe(200);
    const objection = (await staffList()).objections.find((o) => o.state === 'open')!;
    await adel.call('POST', `/objections/${objection.id}/decide`, { remove: true, reason });
    // The one way any protection starts: a late acknowledgment and a new request both use it.
    await api.db.admin(`select app.protect($1, $2, $3, 'active')`, [
      lead!.contact_id,
      lead!.property_id,
      id,
    ]);
    const live = await api.db.admin(
      `select 1 from app.protections where lead_id = $1 and state in ('provisional', 'active')`,
      [id],
    );
    expect(live).toEqual([]);
    expect((await mine()).protections.map((p) => p.refNo)).not.toContain(lead!.ref_no);
    expect((await disputesOf(owner)).objections.map((o) => o.state)).toContain('removed');
  });

  it('ends when the property passes to another number, and when the client is erased', async () => {
    await api.db.admin(
      `update app.property_private set owner_contact_id =
         (select id from app.contacts where phone_e164 = $1)`,
      [STRANGER],
    );
    expect(await mine()).toEqual({
      properties: [],
      requests: [],
      protections: [],
      agreements: [],
    });
    expect((await send(owner)).status).toBe(404);
    // Neither the former owner nor the new one sees the reveal that was made to the former.
    expect(await disputesOf(owner)).toEqual({ objections: [], reports: [], reveals: [] });
    expect((await disputesOf(stranger)).reveals).toEqual([]);
    // The new owner sees the released request, and not the former owner's agreement.
    const next = await mine(stranger);
    expect(next.requests.map((r) => r.id)).toEqual([leadId]);
    expect(next.agreements).toEqual([]);

    await api.db.admin(
      `update app.contacts set anonymised_at = now(), name = null, phone_e164 = null
       where phone_e164 = $1`,
      [CLIENT],
    );
    expect((await mine(stranger)).requests).toEqual([]);
    expect(await api.db.admin(`select 1 from app.owner_releases`)).toEqual([]);
  });
});

const permission = (over: Record<string, unknown> = {}) => ({
  personName: 'DEMO gate keeper',
  personPhone: '01055550000',
  days: [0, 1, 2, 3, 4, 5, 6],
  from: '09:00',
  to: '16:00',
  expiresOn: day(30),
  ...over,
});

// After the tests above the property belongs to the number of `stranger`, and one before it does not.
describe('site access (BR-31)', () => {
  const VISITOR = '+201177770000';
  let lead: string;
  let property: string;
  const accessOf = async (b: Browser = stranger) => {
    const reply = await b.call<OwnerSiteAccess>('GET', '/owner/site-access');
    expect(reply.status, api.logs.join('\n')).toBe(200);
    return reply.data.properties;
  };
  const put = (b: Browser, over: Record<string, unknown> = {}) =>
    b.call('PUT', `/owner/properties/${property}/site-access`, permission(over));
  const stop = (stopped: boolean) =>
    stranger.call('POST', `/owner/properties/${property}/site-access/state`, { stopped });
  const schedule = (time: string, ahead = 2) =>
    hoda.call('POST', `/leads/${lead}/viewings`, {
      date: day(ahead),
      time,
      meetingPoint: 'DEMO gate two',
      listingRef: null,
    });
  const seen = async () => (await hoda.call<LeadViewings>('GET', `/leads/${lead}/viewings`)).data;

  beforeAll(async () => {
    lead = await enter('DEMO Visitor', VISITOR, listingRef);
  });

  it('is set by the owner of the property only, and asks for a sensible window', async () => {
    const [entry] = await accessOf();
    property = entry!.propertyId;
    expect(entry).toMatchObject({ access: null, log: [] });
    const former = api.browser(PUBLIC);
    await former.login(api, OWNER, 'customer_login', privacy);
    expect(await accessOf(former)).toEqual([]);
    expect((await put(former)).status, api.logs.slice(-4).join('\n')).toBe(404);
    expect((await put(stranger, { from: '16:00', to: '09:00' })).status).toBe(422);
    expect((await put(stranger, { days: [] })).status).toBe(422);
    expect((await put(stranger)).status, api.logs.join('\n')).toBe(200);
    expect((await accessOf())[0]!.access).toMatchObject({
      personPhone: '+201055550000',
      from: '09:00',
      stopped: false,
    });
    expect((await seen()).siteAccess).toMatchObject({
      personName: 'DEMO gate keeper',
      problem: null,
    });
  });

  it('holds scheduling and offered times to the days and hours', async () => {
    expect((await schedule('08:59')).code).toBe('SITE_ACCESS_OUTSIDE');
    expect((await schedule('16:00')).code).toBe('SITE_ACCESS_OUTSIDE');
    const outside = await hoda.call('POST', `/leads/${lead}/viewing-times`, {
      times: [
        { date: day(2), time: '10:00' },
        { date: day(2), time: '18:00' },
      ],
      meetingPoint: 'DEMO gate two',
    });
    expect(outside.code).toBe('SITE_ACCESS_OUTSIDE');
    await put(stranger, { expiresOn: day(1) });
    expect((await schedule('10:00')).code).toBe('SITE_ACCESS_OUTSIDE');
    await put(stranger);
    expect((await schedule('09:00')).status, api.logs.join('\n')).toBe(200);
  });

  it('stops at once, tells the team, and cancels nothing', async () => {
    expect((await stop(true)).status, api.logs.join('\n')).toBe(200);
    // An edit does not lift the stop.
    await put(stranger);
    expect((await accessOf())[0]!.access!.stopped).toBe(true);
    const told = await api.db.admin(
      `select 1 from app.notifications where kind = 'site_access.changed'`,
    );
    expect(told.length).toBeGreaterThan(0);
    const { viewings, siteAccess } = await seen();
    const [viewing] = viewings;
    expect(viewing!.state).toBe('scheduled');
    expect(siteAccess!.problem).toBe('SITE_ACCESS_STOPPED');
    const change = (time: string, version: number) =>
      hoda.call('POST', `/viewings/${viewing!.id}/change`, {
        version,
        date: day(2),
        time,
        meetingPoint: 'DEMO gate three',
      });
    expect((await change('11:00', viewing!.version)).code).toBe('SITE_ACCESS_STOPPED');
    // A new meeting point for the same time is not a new visit.
    expect((await change('09:00', viewing!.version)).status, api.logs.join('\n')).toBe(200);
  });

  it('takes offered times back from the client while they are not covered', async () => {
    const third = await enter('DEMO Third', '+201177772222', listingRef);
    await stop(false);
    expect((await offer(hoda, third)).status, api.logs.join('\n')).toBe(200);
    const them = api.browser(PUBLIC);
    await them.login(api, '+201177772222', 'customer_login', privacy);
    const request = async () => (await clientPortalOf(them)).requests[0]!;
    const told = async () =>
      (
        await api.db.admin(
          `select 1 from app.notifications where kind = 'site_access.changed' and record_id = $1`,
          [third],
        )
      ).length;
    expect((await request()).proposal!.times).toHaveLength(2);
    expect(await told()).toBe(0);
    await stop(true);
    expect(await told()).toBeGreaterThan(0);
    expect(await request()).toMatchObject({ proposal: null, canAskTime: true });
    await stop(false);
    expect((await request()).proposal!.times).toHaveLength(2);
    await stop(true);
  });

  it('lets a visit in only by a written exception, and logs it without naming the client', async () => {
    const [viewing] = (await seen()).viewings;
    await api.db.admin(
      `update app.viewings set starts_at = now() - interval '1 minute' where id = $1`,
      [viewing!.id],
    );
    await api.db.admin(
      `insert into app.acknowledgments (lead_id, state, body, shown, phone)
       values ($1, 'pending', 'DEMO disclosure', '{}', $2)`,
      [lead, VISITOR],
    );
    await hoda.call('POST', `/leads/${lead}/acknowledgment/complete`, {
      method: 'paper',
      note: 'DEMO signed paper',
    });
    const [{ code }] = (await api.db.admin<{ code: string }>(
      'select code from app.viewing_codes where viewing_id = $1',
      [viewing!.id],
    )) as [{ code: string }];
    const attend = (typed: string, exception?: string) =>
      hoda.call('POST', `/viewings/${viewing!.id}/attendance`, {
        code: typed,
        ...(exception && { exception }),
      });
    const wrong = code === '000000' ? '000001' : '000000';
    // Refused before the code is looked at, so no try is spent.
    expect((await attend(wrong)).code).toBe('SITE_ACCESS_STOPPED');
    expect((await seen()).viewings[0]!.triesLeft).toBe(3);
    expect((await attend(code, 'x')).status).toBe(422);
    const note = 'DEMO the owner opened the door for DEMO Visitor';
    expect((await attend(wrong, note)).code).toBe('VIEWING_CODE_WRONG');
    expect((await attend(code, note)).status, api.logs.join('\n')).toBe(200);
    expect((await seen()).viewings[0]!.exceptionNote).toBe(note);
    const [entry] = await accessOf();
    expect(entry!.log).toMatchObject([{ requestNo: null, exception: true }]);
    expect(JSON.stringify(entry)).not.toContain('Visitor');
    await expect(api.db.admin(`delete from app.site_access_logs`)).rejects.toThrow();
  });

  it('says only that the time is gone to a client who chooses it', async () => {
    await stop(false);
    const other = await enter('DEMO Other', '+201177771111', listingRef);
    expect((await offer(hoda, other)).status, api.logs.join('\n')).toBe(200);
    const chooser = api.browser(PUBLIC);
    await chooser.login(api, '+201177771111', 'customer_login', privacy);
    const proposal = (await clientPortalOf(chooser)).requests[0]!.proposal!;
    await stop(true);
    const chosen = await chooser.call('POST', `/client/proposals/${proposal.id}/choose`, {
      startsAt: proposal.times[0]!,
    });
    expect(chosen.code).toBe('SLOT_UNAVAILABLE');
  });

  it("puts it in the owner's copy, and clears what erasure asks", async () => {
    const copy = await stranger.call<{ siteAccess: unknown[] }>('GET', '/me/data');
    expect(copy.data.siteAccess).toHaveLength(1);
    // The number of the person who opens the property is erased.
    await api.db.admin(
      `with c as (insert into app.contacts (phone_e164) values ('+201055550000') returning id)
       select app.anonymise_contact(id) from c`,
    );
    expect((await accessOf())[0]!.access).toMatchObject({ personName: null, personPhone: null });
    // Module 4.4 left the free text of a decided dispute behind.
    await api.db.admin('select app.anonymise_contact(contact_id) from app.leads where id = $1', [
      leadId,
    ]);
    const left = await api.db.admin(
      `select reason from app.objections where lead_id = $1
       union all select reason from app.claims where lead_id = $1`,
      [leadId],
    );
    expect(left.length).toBeGreaterThan(1);
    expect(left.every((r) => (r as { reason: string }).reason === 'erased')).toBe(true);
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
      [PUBLIC, 'GET', '/owner/portal'],
      [PUBLIC, 'POST', `/owner/leads/${id}/times`],
      [PUBLIC, 'POST', `/owner/viewings/${id}/feedback`],
      [STAFF, 'POST', `/leads/${id}/owner-release`],
      [PUBLIC, 'GET', '/owner/site-access'],
      [PUBLIC, 'PUT', `/owner/properties/${id}/site-access`],
      [PUBLIC, 'POST', `/owner/properties/${id}/site-access/state`],
      [PUBLIC, 'GET', '/owner/disputes'],
      [PUBLIC, 'POST', '/owner/protections/LD-1/objection'],
      [PUBLIC, 'POST', `/owner/properties/${id}/completion-report`],
      [STAFF, 'GET', '/disputes'],
      [STAFF, 'POST', `/objections/${id}/decide`],
      [STAFF, 'POST', `/completion-reports/${id}/close`],
      [STAFF, 'POST', '/claims'],
      [STAFF, 'POST', `/claims/${id}/withdraw`],
      [STAFF, 'POST', `/claims/${id}/reveal-identity`],
    ] as const) {
      const times = [{ date: day(2), time: '10:00' }];
      const body = path.endsWith('site-access')
        ? method === 'PUT'
          ? permission()
          : undefined
        : path.endsWith('state')
          ? { stopped: true }
          : path.endsWith('times')
            ? { times, meetingPoint: 'DEMO gate' }
            : path.endsWith('feedback')
              ? { answer: 'negotiating' }
              : path.endsWith('release')
                ? { clientType: 'company', activity: 'DEMO' }
                : /objection|close|withdraw/.test(path)
                  ? { reason: 'DEMO reason' }
                  : path.endsWith('completion-report')
                    ? { details: 'DEMO details' }
                    : path.endsWith('decide')
                      ? { remove: false, reason: 'DEMO reason' }
                      : path === '/claims'
                        ? { requestNo: 'LD-1', reportId: null, reason: 'DEMO reason' }
                        : undefined;
      expect((await off.browser(origin).call(method, path, body)).status, path).toBe(404);
    }
  });
});
