import { createHmac } from 'node:crypto';
import type {
  ClientPortal,
  Disclosure,
  Disputes,
  Lead,
  OwnerDisputes,
  BrokerPortal,
  OwnerRepresentations,
  OwnerPortal,
  OwnerSiteAccess,
  OwnerSubmissions,
  PropertyListings,
  referenceResponse,
} from '@madar/contracts';
import { beforeAll, expect, it } from 'vitest';
import type { z } from 'zod';
import { pdf, png } from '../test/files';
import { type Browser, PUBLIC, STAFF } from '../test/support';
import {
  addAuthenticator,
  addProperty,
  addStaffMember,
  api,
  browser,
  logs,
  META_SECRET,
  newPhone,
  sql,
  db,
} from './real';

/** On a real PostgreSQL: a viewing is asked for, answered on WhatsApp, and protected. */
async function person(role: string) {
  const phone = newPhone();
  addStaffMember(phone, role);
  const b = browser(STAFF);
  await b.login(api, phone, 'staff_login');
  await addAuthenticator(b);
  return b;
}
let noha: Browser, rima: Browser, dina: Browser, hoda: Browser;
let slug: string;
let propertyId: string;
let privacyVersionId: string;

beforeAll(async () => {
  [noha, rima] = [await person('sales_manager'), await person('sales_manager')];
  [dina, hoda] = [await person('system_reviewer'), await person('coordinator')];

  const read = async (id: string) =>
    (
      await noha.call<{ version: number; scopes: { id: string }[]; documents: { id: string }[] }>(
        'GET',
        `/properties/${id}`,
      )
    ).data;
  const { id } = (await addProperty(noha)).data;
  propertyId = id;
  const query = `recordType=property&recordId=${id}&kind=ownership`;
  const sent = await noha.call<{ id: string }>('POST', `/documents/uploads?${query}`, pdf(id));
  await noha.call('POST', `/documents/${sent.data.id}/finalize`);
  const { version } = await read(id);
  await noha.call('POST', `/properties/${id}/submit`, { version });
  for (const reviewer of [dina, rima]) {
    const p = await read(id);
    await reviewer.call('POST', `/properties/${id}/reviews`, {
      decision: 'approve',
      version: p.version,
      checklist: { ownership: true, owner: true, licence: 'not_needed' },
      documentIds: p.documents.map((d) => d.id),
    });
  }
  await noha.call('POST', `/properties/${id}/listings`, {
    scopeId: (await read(id)).scopes[0]!.id,
  });
  const listing = async () =>
    (await noha.call<PropertyListings>('GET', `/properties/${id}/listings`)).data.listings[0]!;
  // BR-69: the owner is asked, and answers «موافق» from their own number.
  const sentConsent = await noha.call('POST', `/properties/${id}/owner-consent/send`, {
    operation: 'rent',
  });
  expect(sentConsent.status, logs.join('\n')).toBe(200);
  const consentMessage = `wamid.consent-${id}`;
  sql(`update app.messages set provider_id = '${consentMessage}'
       where record_id = '${id}' and type = 'owner_consent';`);
  await answer('+201100000001', consentMessage);
  sql(`do $$ begin
    if app.consent_state('${id}', 'rent') <> 'agreed' then raise exception 'no agreement'; end if;
    end $$;`);
  const { id: listingId, version: seen } = await listing();
  const published = await noha.call('POST', `/listings/${listingId}/publish`, {
    version: seen,
    ownerAgreed: true,
  });
  expect(published.status, logs.join('\n')).toBe(200);
  slug = (await listing()).slug;
  const privacy = await browser(PUBLIC).call<{ id: string }>('GET', '/content/privacy/current');
  privacyVersionId = privacy.data.id;
});

/** What Meta sends when the person presses "موافق" under our message. */
async function answer(from: string, quoted: string) {
  const body = JSON.stringify({
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '777' },
              messages: [
                {
                  id: `wamid.${crypto.randomUUID()}`,
                  from: from.slice(1),
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: 'button',
                  button: { text: 'موافق', payload: 'ack' },
                  context: { id: quoted },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = createHmac('sha256', META_SECRET).update(body).digest('hex');
  const response = await api.fetch(
    new Request(`${PUBLIC}/api/v1/webhooks/whatsapp`, {
      method: 'POST',
      body,
      headers: { 'x-hub-signature-256': `sha256=${signature}` },
    }),
  );
  expect(response.status, logs.join('\n')).toBe(200);
}

it('protects a client who asks twice at once and then agrees (BR-13, BR-50)', async () => {
  const visitor = browser(PUBLIC);
  const shown = await visitor.call<{ disclosure: Disclosure }>(
    'GET',
    `/public/listings/${slug}/disclosure`,
  );
  const phone = newPhone();
  const form = () => ({
    key: crypto.randomUUID(),
    name: 'DEMO Client',
    phone,
    privacyVersionId,
    disclosureHash: shown.data.disclosure.hash,
    priorKnowledge: null,
  });
  const both = await Promise.all(
    [form(), form()].map((body) =>
      visitor.call('POST', `/public/listings/${slug}/viewing-requests`, body),
    ),
  );
  expect(
    both.map((r) => r.status),
    logs.join('\n'),
  ).toEqual([200, 200]);
  sql(`do $$ begin
    if (select count(*) from app.protections p join app.contacts c on c.id = p.contact_id
        where c.phone_e164 = '${phone}') <> 1
      or (select count(*) from app.leads l join app.contacts c on c.id = l.contact_id
        where c.phone_e164 = '${phone}') <> 1
      then raise exception 'expected one lead and one protection'; end if; end $$;`);

  // The provider's answer to our own send is what gives the message its WhatsApp id.
  const quoted = `wamid.ack-${phone}`;
  sql(`update app.messages set provider_id = '${quoted}'
       where recipient = '${phone}' and type = 'ack_disclosure';`);
  await answer(phone, quoted);

  const page = await hoda.call<{ leads: { id: string; phone: string }[] }>('GET', '/leads');
  const mine = page.data.leads.find((l) => l.phone === phone)!;
  const lead = await hoda.call<Lead>('GET', `/leads/${mine.id}`);
  expect(lead.data, logs.join('\n')).toMatchObject({
    ack: 'completed',
    protection: { state: 'active' },
    acknowledgment: { method: 'whatsapp_reply' },
  });
});

it('CC-10: completes an acknowledgment while the job that lapses it runs', async () => {
  for (let round = 0; round < 4; round += 1) {
    const phone = newPhone();
    const visitor = browser(PUBLIC);
    const shown = await visitor.call<{ disclosure: Disclosure }>(
      'GET',
      `/public/listings/${slug}/disclosure`,
    );
    const asked = await visitor.call('POST', `/public/listings/${slug}/viewing-requests`, {
      key: crypto.randomUUID(),
      name: 'DEMO Client',
      phone,
      privacyVersionId,
      disclosureHash: shown.data.disclosure.hash,
      priorKnowledge: null,
    });
    expect(asked.status, logs.join('\n')).toBe(200);
    // Its seven days are over, and nothing has noticed yet.
    sql(`update app.protections p set provisional_until = now() - interval '1 minute'
         from app.contacts c where c.id = p.contact_id and c.phone_e164 = '${phone}';`);
    const page = await hoda.call<{ leads: { id: string; phone: string }[] }>('GET', '/leads');
    const { id } = page.data.leads.find((l) => l.phone === phone)!;

    const [done] = await Promise.all([
      hoda.call('POST', `/leads/${id}/acknowledgment/complete`, {
        method: 'paper',
        note: 'DEMO signed paper',
      }),
      db.asService('sweep_protections'),
    ]);
    expect(done.status, logs.join('\n')).toBe(200);
    // One live protection, active, whichever of the two came first.
    sql(`do $$ begin
      if (select string_agg(p.state, ',' order by p.state) from app.protections p
          join app.contacts c on c.id = p.contact_id
          where c.phone_e164 = '${phone}' and p.state in ('provisional', 'active')) is distinct from 'active'
        then raise exception 'expected exactly one active protection'; end if; end $$;`);
  }
});

it('records one attendance when the right code is sent twice at once (BR-18)', async () => {
  const page = await hoda.call<{ leads: { id: string }[] }>('GET', '/leads');
  const id = page.data.leads[0]!.id;
  const version = async () => (await hoda.call<Lead>('GET', `/leads/${id}`)).data.version;
  await hoda.call('POST', `/leads/${id}/activities`, { kind: 'call', body: null, followUp: null });
  await hoda.call('POST', `/leads/${id}/qualify`, { version: await version(), note: null });
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(
    Date.now() + 86_400_000,
  );
  const set = await hoda.call<{ id: string }>('POST', `/leads/${id}/viewings`, {
    date: tomorrow,
    time: '11:00',
    meetingPoint: 'DEMO square',
    listingRef: null,
  });
  expect(set.status, logs.join('\n')).toBe(200);
  // The day of the viewing comes, and the client reads the code from the message.
  sql(
    `update app.viewings set starts_at = now() - interval '1 minute' where id = '${set.data.id}';`,
  );
  const code = /\d{6}/.exec(
    sql(`select 'code=' || code from app.viewing_codes where viewing_id = '${set.data.id}';`)
      .toString()
      .split('code=')[1]!,
  )![0];
  const both = await Promise.all(
    [code, code].map((typed) =>
      hoda.call('POST', `/viewings/${set.data.id}/attendance`, { code: typed }),
    ),
  );
  expect(both.map((r) => r.status).sort(), logs.join('\n')).toEqual([200, 409]);
  sql(`do $$ begin
    if (select count(*) from app.attendance_records where viewing_id = '${set.data.id}') <> 1
      then raise exception 'expected one attendance record'; end if; end $$;`);
});

it('gives one number to one referrer when two name it at once (BR-33)', async () => {
  const owner = newPhone();
  const refer = () =>
    browser(PUBLIC).call('POST', '/public/referrals', {
      key: crypto.randomUUID(),
      name: 'DEMO Referrer',
      phone: newPhone(),
      privacyVersionId,
      ownerName: 'DEMO Owner',
      ownerPhone: owner,
      ownerAware: true,
      type: 'warehouse',
      area: '10th-of-ramadan',
      operation: 'rent',
      areaM2: null,
    });
  const answers = await Promise.all([refer(), refer()]);
  expect(
    answers.map((a) => a.status),
    logs.join('\n'),
  ).toEqual([200, 200]);
  const states = sql(
    `select string_agg('state=' || state, ',' order by state) from app.prospects
     where owner_phone = '${owner}' or first_ref = (
       select ref_no from app.prospects where owner_phone = '${owner}')`,
  ).toString();
  expect(states).toContain('state=duplicate,state=new');
});

it('offers times that the client chooses and the owner follows, through the Data API', async () => {
  const phone = newPhone();
  const visitor = browser(PUBLIC);
  const shown = await visitor.call<{ disclosure: Disclosure }>(
    'GET',
    `/public/listings/${slug}/disclosure`,
  );
  const asked = await visitor.call('POST', `/public/listings/${slug}/viewing-requests`, {
    key: crypto.randomUUID(),
    name: 'DEMO Client',
    phone,
    privacyVersionId,
    disclosureHash: shown.data.disclosure.hash,
    priorKnowledge: null,
  });
  expect(asked.status, logs.join('\n')).toBe(200);
  const page = await hoda.call<{ leads: { id: string; phone: string }[] }>('GET', '/leads');
  const { id } = page.data.leads.find((l) => l.phone === phone)!;
  await hoda.call('POST', `/leads/${id}/activities`, { kind: 'call', body: null, followUp: null });
  const { version } = (await hoda.call<Lead>('GET', `/leads/${id}`)).data;
  await hoda.call('POST', `/leads/${id}/qualify`, { version, note: null });

  const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString();
  // The owner sees the request once staff write what may be told, and sends times as an array.
  const released = await hoda.call('POST', `/leads/${id}/owner-release`, {
    clientType: 'company',
    activity: 'DEMO packaging',
  });
  expect(released.status, logs.join('\n')).toBe(200);
  const owner = browser(PUBLIC);
  await owner.login(api, '+201100000001', 'customer_login', privacyVersionId);
  const owned = async () => (await owner.call<OwnerPortal>('GET', '/owner/portal')).data;
  const before = await owned();
  expect(before.properties.length, logs.join('\n')).toBeGreaterThan(0);
  expect(before.agreements.length).toBeGreaterThan(0);
  expect(before.protections.map((p) => p.state)).toContain('provisional');
  expect(before.requests.find((r) => r.id === id)).toMatchObject({ canSendTimes: true });
  expect(JSON.stringify(before)).not.toContain(phone);
  const sentTimes = await owner.call('POST', `/owner/leads/${id}/times`, {
    times: [
      { date: day(5).slice(0, 10), time: '10:00' },
      { date: day(6).slice(0, 10), time: '12:30' },
    ],
  });
  expect(sentTimes.status, logs.join('\n')).toBe(200);
  expect((await owned()).requests.find((r) => r.id === id)!.sentTimes).toHaveLength(2);

  const offered = await hoda.call('POST', `/leads/${id}/viewing-times`, {
    times: [
      { date: day(3).slice(0, 10), time: '11:00' },
      { date: day(4).slice(0, 10), time: '13:30' },
    ],
    meetingPoint: 'DEMO square',
  });
  expect(offered.status, logs.join('\n')).toBe(200);

  const client = browser(PUBLIC);
  await client.login(api, phone, 'customer_login', privacyVersionId);
  const portal = async () => (await client.call<ClientPortal>('GET', '/client/portal')).data;
  const proposal = (await portal()).requests[0]!.proposal!;
  expect(proposal.times).toHaveLength(2);
  const chosen = await client.call('POST', `/client/proposals/${proposal.id}/choose`, {
    startsAt: proposal.times[1]!,
  });
  expect(chosen.status, logs.join('\n')).toBe(200);
  const [viewing] = (await portal()).viewings;
  expect(Date.parse(viewing!.startsAt)).toBe(Date.parse(proposal.times[1]!));
  expect(viewing!.code).toMatch(/^\d{6}$/);

  // Module 4.4: the owner objects and reports, the team keeps the protection and opens a claim.
  const requestNo = (await hoda.call<Lead>('GET', `/leads/${id}`)).data.refNo;
  const protection = (await owned()).protections.find((p) => p.refNo === requestNo)!;
  const objected = await owner.call<{ id: string }>(
    'POST',
    `/owner/protections/${protection.refNo}/objection`,
    { reason: 'DEMO objection' },
  );
  expect(objected.status, logs.join('\n')).toBe(200);
  const reported = await owner.call('POST', `/owner/properties/${propertyId}/completion-report`, {
    details: 'DEMO completion',
  });
  expect(reported.status, logs.join('\n')).toBe(200);

  const boss = await person('executive');
  const decided = await boss.call('POST', `/objections/${objected.data.id}/decide`, {
    remove: false,
    reason: 'DEMO kept',
  });
  expect(decided.status, logs.join('\n')).toBe(200);
  const waiting = (await boss.call<Disputes>('GET', '/disputes')).data.reports;
  const report = waiting.find((r) => r.requests.some((q) => q.requestNo === protection.refNo))!;
  const opened = await hoda.call<{ id: string }>('POST', '/claims', {
    requestNo: protection.refNo,
    reportId: report.id,
    reason: 'DEMO claim',
  });
  expect(opened.status, logs.join('\n')).toBe(200);
  const claim = (await boss.call<Disputes>('GET', '/disputes')).data.claims.find(
    (c) => c.id === opened.data.id,
  )!;
  // No text has the reveal clause, so the identity stays with Madar (BR-63).
  const locked = await boss.call('POST', `/claims/${claim.id}/reveal-identity`);
  expect(locked.code).toBe('NO_IDENTITY_CLAUSE');
  const theirs = (await owner.call<OwnerDisputes>('GET', '/owner/disputes')).data;
  expect(theirs.objections).toContainEqual(expect.objectContaining({ state: 'kept' }));
  expect(theirs.reveals).toEqual([]);

  // Module 4.5: the days travel as an array and the hours as times, through the Data API.
  const set = await owner.call('PUT', `/owner/properties/${propertyId}/site-access`, {
    personName: 'DEMO gate keeper',
    personPhone: newPhone(),
    days: [0, 1, 2, 3, 4, 5, 6],
    from: '09:00',
    to: '16:00',
    expiresOn: day(30).slice(0, 10),
  });
  expect(set.status, logs.join('\n')).toBe(200);
  const stopped = await owner.call('POST', `/owner/properties/${propertyId}/site-access/state`, {
    stopped: true,
  });
  expect(stopped.status, logs.join('\n')).toBe(200);
  const access = (await owner.call<OwnerSiteAccess>('GET', '/owner/site-access')).data;
  expect(access.properties.find((p) => p.propertyId === propertyId)!.access).toMatchObject({
    from: '09:00',
    stopped: true,
  });
  // Taken away again: other files run against this database, and a stop would hold their viewings.
  sql(`delete from app.site_access where property_id = '${propertyId}'`);
});

it('takes a property and its files from the owner, through the Data API and Storage', async () => {
  const owner = browser(PUBLIC);
  await owner.login(api, newPhone(), 'customer_login', privacyVersionId);
  const reference = await owner.call<z.infer<typeof referenceResponse>>('GET', '/reference');
  const area = reference.data.areas.find((a) => a.code === '10th-of-ramadan')!;
  const added = await owner.call<{ id: string }>(
    'POST',
    '/owner/properties',
    {
      type: 'warehouse',
      areaId: area.id,
      name: 'DEMO owner store',
      ownerName: 'DEMO Owner',
      landM2: null,
      specs: {},
      buildings: null,
      measures: { areaM2: 900, heightM: null, powerKva: null, loadingDoors: null, frontageM: null },
      offers: [{ operation: 'rent', price: '5000000' }],
      division: null,
    },
    { 'idempotency-key': crypto.randomUUID() },
  );
  expect(added.status, logs.join('\n')).toBe(200);
  const { id } = added.data;
  for (const [kind, file] of [
    ['ownership', pdf(id)],
    ['photo', png()],
  ] as const) {
    const sent = await owner.call<{ state: string }>(
      'POST',
      `/owner/properties/${id}/uploads?kind=${kind}`,
      file,
    );
    expect(sent.data, logs.join('\n')).toMatchObject({ state: 'available' });
  }
  const mine = async () =>
    (await owner.call<OwnerSubmissions>('GET', '/owner/submissions')).data.submissions;
  const [submission] = await mine();
  expect(submission).toMatchObject({ id, photos: 1, papers: 1, canSplit: true });
  // The arrays of the division cross the Data API as they are.
  const divided = await owner.call('POST', `/owner/properties/${id}/parts`, {
    version: submission!.version,
    components: [
      { name: 'DEMO hall', kind: 'building', areaM2: 900, heightM: null, powerKva: null },
    ],
    facilities: [],
    parts: [],
  });
  expect(divided.status, logs.join('\n')).toBe(200);
  expect((await mine())[0]).toMatchObject({ canSplit: false });
});

it('takes a property from a broker, and the owner’s yes with a code of their own', async () => {
  const [brokerPhone, ownerPhone] = [newPhone(), newPhone()];
  const [broker, owner] = [browser(PUBLIC), browser(PUBLIC)];
  await broker.login(api, brokerPhone, 'customer_login', privacyVersionId);
  await owner.login(api, ownerPhone, 'customer_login', privacyVersionId);
  // A reviewer approved the register paper.
  sql(`
    with a as (select a.id from app.accounts a join app.contacts c on c.id = a.contact_id
        where c.phone_e164 = '${brokerPhone}'),
      g as (insert into app.account_roles (account_id, role) select id, 'broker' from a),
      r as (insert into app.verification_requests (account_id, subject, claimed_name,
          registration_no) select id, 'broker', 'DEMO Broker', 'DEMO-1' from a returning id)
    insert into app.verification_decisions (request_id, verdict, expires_on, decided_by)
    select r.id, 'approved', '2030-01-01', s.id from r, app.staff s limit 1;`);
  const reference = await broker.call<z.infer<typeof referenceResponse>>('GET', '/reference');
  const added = await broker.call<{ id: string }>(
    'POST',
    '/broker/properties',
    {
      type: 'warehouse',
      areaId: reference.data.areas.find((a) => a.code === '10th-of-ramadan')!.id,
      name: 'DEMO broker store',
      ownerName: 'DEMO Owner',
      ownerPhone,
      ownerInformed: true,
      landM2: null,
      specs: {},
      buildings: null,
      measures: { areaM2: 900, heightM: null, powerKva: null, loadingDoors: null, frontageM: null },
      offers: [{ operation: 'rent', price: '5000000' }],
      division: null,
    },
    { 'idempotency-key': crypto.randomUUID() },
  );
  expect(added.status, logs.join('\n')).toBe(200);

  const [request] = (await owner.call<OwnerRepresentations>('GET', '/owner/representations')).data
    .requests;
  const path = `/owner/representations/${request!.id}`;
  const issued = await owner.call<{ challengeId: string }>('POST', `${path}/code`);
  expect(issued.status, logs.join('\n')).toBe(200);
  const answered = await owner.call('POST', `${path}/answer`, {
    agree: true,
    challengeId: issued.data.challengeId,
    code: api.lastCode(ownerPhone),
  });
  expect(answered.status, logs.join('\n')).toBe(200);
  const theirs = (await broker.call<BrokerPortal>('GET', '/broker/portal')).data;
  expect(theirs.properties).toMatchObject([{ id: added.data.id, representation: 'confirmed' }]);
});
