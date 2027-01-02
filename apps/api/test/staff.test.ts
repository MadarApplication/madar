import { type Permission, ROLE_PERMISSIONS, STAFF_ROLES, type StaffRole } from '@madar/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Browser, PUBLIC, raise, signInStaff, STAFF, TestApi, testEnv } from './support';

let api: TestApi;
let boss: Browser;
beforeEach(async () => {
  api = await TestApi.create({ ...testEnv, PORTALS: 'on' });
  await api.db.staff('+201000000001', 'executive');
  await api.db.admin(`update app.accounts set auth_user_id = null`);
  boss = await signIn('+201000000001');
});

const signIn = (phone: string) => signInStaff(api, phone);
const person = (phone: string, roles: StaffRole[] = ['coordinator'], areaIds: string[] = []) => ({
  phone,
  name: 'DEMO Person',
  roles,
  areaIds,
});
const add = async (phone: string, roles?: StaffRole[]) =>
  (await boss.call<{ id: string }>('POST', '/staff', person(phone, roles))).data.id;

interface Listed {
  id: string;
  phone: string;
  active: boolean;
  version: number;
  isSelf: boolean;
  hasLoggedIn: boolean;
}
const list = async () => (await boss.call<{ staff: Listed[] }>('GET', '/staff')).data.staff;

describe('staff management', () => {
  it('adds a person, who can then log in and add an authenticator', async () => {
    const id = await add('01000000010');
    expect((await list()).find((s) => s.id === id)).toMatchObject({
      phone: '+201000000010',
      hasLoggedIn: false,
      isSelf: false,
    });
    const newcomer = await signIn('+201000000010');
    expect((await newcomer.call('GET', '/me/permissions')).data).toEqual(
      ROLE_PERMISSIONS.coordinator,
    );
    expect((await list()).find((s) => s.id === id)?.hasLoggedIn).toBe(true);
  });

  it('names the wrong field, and turns each refusal into its status', async () => {
    const bad = await boss.call('POST', '/staff', person('123', ['sales']));
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.error!.fields!)).toContain('phone');
    const noArea = await boss.call('POST', '/staff', person('01000000011', ['data_collector']));
    expect(Object.keys(noArea.error!.fields!)).toEqual(['areaIds']);
    expect(await boss.call('POST', '/staff', person('01000000001'))).toMatchObject({
      status: 409,
      code: 'PHONE_IN_USE',
    });
    const id = await add('01000000011');
    const { phone: _phone, ...edit } = person('', ['finance']);
    const patch = (version: number) => boss.call('PATCH', `/staff/${id}`, { ...edit, version });
    expect((await patch(1)).status).toBe(200);
    expect(await patch(1)).toMatchObject({ status: 409, code: 'STALE_VERSION' });
  });

  it('T-17: ends an open session at once when the person is deactivated', async () => {
    const id = await add('01000000012');
    const leaver = await signIn('+201000000012');
    expect((await boss.call('POST', `/staff/${id}/deactivate`)).status).toBe(200);
    expect((await leaver.call('GET', '/me')).code).toBe('UNAUTHENTICATED');
    expect((await leaver.call('POST', '/session/refresh')).status).toBe(401);
    // No code is sent any more, and the answer does not say why.
    api.sent.length = 0;
    const again = api.browser(STAFF);
    const sent = await again.call('POST', '/otp/send', {
      purpose: 'staff_login',
      phone: '01000000012',
    });
    expect([sent.status, api.sent.length]).toEqual([200, 0]);
  });

  it.each([true, false])(
    'asks for a new authenticator after a reset (login service up: %s)',
    async (serviceWorks) => {
      const id = await add('01000000013');
      const before = await signIn('+201000000013');
      api.auth.removalWorks = serviceWorks;
      expect((await boss.call('POST', `/staff/${id}/authenticator/reset`)).status).toBe(200);
      expect(api.logs.some((l) => l.includes('staff.login_not_removed'))).toBe(!serviceWorks);
      expect((await before.call('GET', '/me')).code).toBe('UNAUTHENTICATED');

      const after = api.browser(STAFF);
      const next = await after.login(api, '+201000000013', 'staff_login');
      expect(next.data).toEqual({ next: 'totp_setup' });
      await raise(after);
      // A renewed old session is still worth nothing, even if the old login survived.
      await before.call('POST', '/session/refresh');
      expect((await before.call('GET', '/me')).status).toBe(401);
    },
  );

  it('D-27: moves the login to a new number, with a new authenticator', async () => {
    const id = await add('01000000014');
    const before = await signIn('+201000000014');
    const change = (phone: string) =>
      boss.call('POST', `/staff/${id}/phone`, { version: 1, phone });
    expect(await change('01000000001')).toMatchObject({ status: 409, code: 'PHONE_IN_USE' });
    expect((await before.call('GET', '/me')).status).toBe(200);
    expect((await change('01000000015')).status).toBe(200);
    expect((await before.call('GET', '/me')).code).toBe('UNAUTHENTICATED');

    const after = api.browser(STAFF);
    expect((await after.login(api, '+201000000015', 'staff_login')).data).toEqual({
      next: 'totp_setup',
    });
    // The old number means nothing to the staff site any more, and is free for a customer.
    api.sent.length = 0;
    await api
      .browser(STAFF)
      .call('POST', '/otp/send', { purpose: 'staff_login', phone: '01000000014' });
    expect(api.sent).toHaveLength(0);
    const privacy = await api.db.privacyText();
    const customer = await api
      .browser(PUBLIC)
      .login(api, '+201000000014', 'customer_login', privacy);
    expect(customer.data).toEqual({ next: 'done' });
  });

  it('D-27: lets a former employee back with new roles and a new authenticator', async () => {
    const id = await add('01000000016', ['executive']);
    const before = await signIn('+201000000016');
    const back = () =>
      boss.call('POST', `/staff/${id}/reopen`, { version: 1, ...person('01000000017') });
    expect(await back()).toMatchObject({ status: 409, code: 'STAFF_ACTIVE' });
    expect((await boss.call('POST', `/staff/${id}/deactivate`)).status).toBe(200);
    const version = (await list()).find((s) => s.id === id)!.version;
    const again = await boss.call('POST', `/staff/${id}/reopen`, {
      version,
      ...person('01000000017'),
    });
    expect(again.status).toBe(200);
    expect((await before.call('GET', '/me')).status).toBe(401);
    const after = await signIn('+201000000017');
    expect((await after.call('GET', '/me/permissions')).data).toEqual(ROLE_PERMISSIONS.coordinator);
  });
});

/** 08-api-inventory.md, in code. A new endpoint fails the first test until it is listed here. */
const ACCESS: Record<string, 'public' | 'self' | Permission | Permission[]> = {
  'POST /otp/send': 'public',
  'POST /otp/verify': 'public',
  'POST /session/refresh': 'self',
  'POST /session/logout': 'self',
  'POST /staff/session/totp/setup': 'self',
  'POST /staff/session/totp': 'self',
  'GET /me': 'self',
  'GET /me/permissions': 'self',
  'GET /reference': 'public',
  'GET /content/{kind}/{version}': 'public',
  'GET /policy/current': 'self',
  'POST /policy/versions': 'policy.issue',
  'GET /staff': 'staff.manage',
  'POST /staff': 'staff.manage',
  'PATCH /staff/{id}': 'staff.manage',
  'POST /staff/{id}/deactivate': 'staff.manage',
  'POST /staff/{id}/authenticator/reset': 'staff.manage',
  'POST /staff/{id}/phone': 'staff.manage',
  'POST /staff/{id}/reopen': 'staff.manage',
  // Permission belongs to the property or the deal: documents.test.ts walks through every role.
  'POST /documents/uploads': 'self',
  'POST /documents/{id}/finalize': 'self',
  'GET /documents/{id}': 'self',
  'GET /documents/{id}/url': 'self',
  'GET /documents/{id}/content': 'self',
  'GET /audit': 'audit.read',
  // A customer's own account: supabase/tests/verification.test.ts refuses staff there.
  'GET /me/account': 'self',
  'GET /me/privacy': 'self',
  'GET /me/data': 'self',
  'POST /me/erasure-request': 'self',
  'GET /privacy-requests': 'privacy.manage',
  'GET /privacy-requests/{id}': 'privacy.manage',
  'POST /privacy-requests/{id}/decide': 'privacy.manage',
  'POST /me/roles': 'self',
  'POST /me/companies': 'self',
  'GET /role-verifications': 'role.verify',
  'GET /role-verifications/{id}': 'role.verify',
  'POST /role-verifications/{id}/decide': 'role.verify',
  // Which property and which of its owners: supabase/tests/properties.test.ts.
  'GET /properties': ['property.update', 'property.source_approve'],
  'GET /properties/{id}': ['property.update', 'property.source_approve'],
  'POST /properties': 'property.create',
  'PATCH /properties/{id}': 'property.update',
  'PUT /properties/{id}/components': 'property.update',
  'POST /properties/{id}/scopes': 'property.update',
  'POST /properties/{id}/scopes/{scopeId}/price': 'property.update',
  'POST /properties/{id}/scopes/{scopeId}/remove': 'property.update',
  'POST /properties/{id}/submit': 'property.create',
  'POST /properties/{id}/reopen': 'property.update',
  'POST /properties/{id}/reviews': ['property.review_first', 'property.review_second'],
  'POST /properties/{id}/source-changes': 'property.update',
  'POST /source-changes/{id}/decide': 'property.source_approve',
  'GET /properties/{id}/consent': ['property.update', 'property.source_approve'],
  'POST /properties/{id}/owner-consent/send': 'consent.request',
  'POST /properties/{id}/owner-consent/record': 'consent.request',
  'POST /properties/{id}/agreements': 'agreement.manage',
  'POST /properties/{id}/agreements/{agreementId}/end': 'agreement.manage',
  'POST /properties/{id}/representations': 'agreement.manage',
  'POST /properties/{id}/broker-terms': 'agreement.manage',
  'POST /properties/{id}/broker-terms/{termsId}/withdraw': 'agreement.manage',
  'POST /properties/{id}/owner-checks': ['property.review_first', 'property.review_second'],
  'GET /properties/{id}/listings': ['property.update', 'property.source_approve'],
  'POST /properties/{id}/listings': 'property.update',
  'POST /listings/{id}/price': 'property.update',
  'POST /listings/{id}/photos': 'property.update',
  'POST /listings/{id}/photos/{photoId}/remove': 'property.update',
  'POST /listings/{id}/publish': 'listing.publish',
  'POST /listings/{id}/pause': 'property.update',
  'POST /listings/{id}/confirm': 'property.update',
  // Public forms, checked in requests.test.ts.
  'GET /public/listings/{slug}/disclosure': 'public',
  'GET /public/terms': 'public',
  'POST /public/listings/{slug}/viewing-requests': 'public',
  'POST /public/requests': 'public',
  'POST /public/referrals': 'public',
  // The list of adverts asks for property.create instead: properties.test.ts in the database.
  'GET /prospects': 'lead.read',
  'POST /prospects/{id}/outcome': ['lead.write', 'property.create'],
  'POST /threads': 'property.create',
  'POST /prospects/{id}/property': 'property.create',
  'GET /leads': 'lead.read',
  'GET /leads/{id}': 'lead.read',
  'GET /viewings': 'viewing.schedule',
  'GET /leads/{id}/viewings': 'lead.read',
  'POST /leads/{id}/viewings': 'viewing.schedule',
  'POST /leads/{id}/viewing-times': 'viewing.schedule',
  'GET /client/portal': 'self',
  'GET /owner/portal': 'self',
  'GET /broker/portal': 'self',
  'POST /broker/properties': 'self',
  'GET /me/referrals': 'self',
  'GET /owner/representations': 'self',
  'POST /owner/representations/{id}/code': 'self',
  'POST /owner/representations/{id}/answer': 'self',
  'POST /owner/leads/{id}/times': 'self',
  'POST /owner/viewings/{id}/feedback': 'self',
  'GET /owner/submissions': 'self',
  'POST /owner/properties': 'self',
  'POST /owner/properties/{id}/parts': 'self',
  'POST /owner/properties/{id}/uploads': 'self',
  'GET /owner/site-access': 'self',
  'PUT /owner/properties/{id}/site-access': 'self',
  'POST /owner/properties/{id}/site-access/state': 'self',
  'GET /owner/disputes': 'self',
  'POST /owner/protections/{ref}/objection': 'self',
  'POST /owner/properties/{id}/completion-report': 'self',
  'GET /disputes': ['protection.decide', 'claim.open', 'claim.decide'],
  'POST /objections/{id}/decide': 'protection.decide',
  'POST /completion-reports/{id}/close': 'claim.open',
  'POST /claims': 'claim.open',
  'POST /claims/{id}/withdraw': 'claim.decide',
  'POST /claims/{id}/reveal-identity': 'claim.decide',
  'POST /leads/{id}/owner-release': 'lead.qualify',
  'POST /client/proposals/{id}/choose': 'self',
  'POST /client/viewings/{id}/cancel': 'self',
  'POST /client/requests/{id}/ask-time': 'self',
  'POST /viewings/{id}/change': 'viewing.schedule',
  'POST /viewings/{id}/cancel': 'viewing.schedule',
  'POST /viewings/{id}/attendance': 'attendance.record',
  'POST /leads': 'lead.write',
  'POST /leads/{id}/activities': 'lead.write',
  'POST /leads/{id}/close': 'lead.write',
  'POST /leads/{id}/qualify': 'lead.qualify',
  'POST /leads/{id}/assign': 'lead.assign',
  'POST /leads/{id}/acknowledgment/send': 'ack.complete',
  'POST /leads/{id}/acknowledgment/complete': 'ack.complete',
  'POST /leads/{id}/prior-knowledge': 'protection.decide',
  // The database answers who may list the people: supabase/tests/properties.test.ts.
  'GET /lead-assignees': 'self',
  'POST /staff/{id}/hand-over': 'staff.manage',
  'GET /leads/{id}/deals': 'deal.read',
  'POST /leads/{id}/documented-agreements': 'deal.manage',
  'POST /deals': 'deal.manage',
  'GET /deals': 'deal.read',
  'GET /deals/{id}': 'deal.read',
  'POST /deals/{id}/move-to-documentation': 'deal.manage',
  'POST /deals/{id}/cancel': 'deal.manage',
  'POST /deals/{id}/not-completed': 'deal.manage',
  'POST /deals/{id}/contract-versions': 'contract.upload',
  'POST /deals/{id}/payment-proof': 'contract.upload',
  'POST /deals/{id}/confirm-completion': 'deal.confirm',
  'POST /deals/{id}/early-termination': 'deal.manage',
  'GET /commission-lines': 'commission.read',
  'GET /home': 'self',
  'GET /protections': 'lead.read',
  'GET /deals/{id}/economics': 'commission.read',
  'POST /deals/{id}/costs': 'economics.write',
  'POST /deal-costs/{id}/reversals': 'economics.write',
  'GET /reports/sales': 'report.sales',
  'PUT /reports/ad-spend': 'report.ad_spend',
  'GET /reports/incentive-data': ['report.sales', 'commission.read'],
  'POST /commission-lines/{id}/approve': 'commission.approve',
  'POST /commission-lines/{id}/receipts': 'receipt.record',
  'POST /receipts/{id}/reversals': 'receipt.record',
  'POST /money-back-requests/{id}/decision': 'receipt.reverse_approve',
  'POST /commission-lines/{id}/settlement': 'settlement.decide',
  // The database answers whether this person reads the property: listings.test.ts.
  'GET /listing-photos/{id}': 'self',
  'GET /public/listings': 'public',
  'GET /public/listings/{slug}': 'public',
  'GET /public/counts': 'public',
  'GET /public/photos/{id}': 'public',
  'GET /notifications': 'self',
  'POST /notifications/read': 'self',
};
const NOBODY = '00000000-0000-4000-8000-000000000000';
const facts = {
  type: 'warehouse',
  areaId: NOBODY,
  name: 'DEMO',
  landM2: null,
  specs: {},
  address: null,
  plot: null,
  ownerName: null,
  ownerPhone: null,
  ownerInformed: false,
  represented: false,
  location: null,
};
const measures = {
  areaM2: 1,
  heightM: null,
  powerKva: null,
  loadingDoors: null,
  frontageM: null,
};
/** Valid input, so that only permission can refuse. The person and the property do not exist. */
const BODIES: Record<string, unknown> = {
  'POST /owner/representations/{id}/answer': { agree: false },
  'POST /broker/properties': {
    type: 'warehouse',
    areaId: '00000000-0000-4000-8000-000000000000',
    name: 'DEMO',
    landM2: null,
    specs: {},
    buildings: null,
    measures: { areaM2: 1, heightM: null, powerKva: null, loadingDoors: null, frontageM: null },
    ownerName: 'DEMO',
    ownerPhone: '+201000000000',
    ownerInformed: true,
    offers: [{ operation: 'rent', price: '1' }],
    division: null,
  },
  'POST /privacy-requests/{id}/decide': { verdict: 'erased' },
  'POST /role-verifications/{id}/decide': { verdict: 'approved' },
  'POST /prospects/{id}/outcome': { version: 1, outcome: 'contacted' },
  'POST /threads': {
    type: 'warehouse',
    areaId: '00000000-0000-4000-8000-000000000000',
    foundWhere: 'DEMO group',
    link: null,
    ownerName: null,
    ownerPhone: null,
    notes: null,
  },
  'POST /prospects/{id}/property': { ...facts, source: 'owner', measures, offers: [] },
  'POST /policy/versions': { values: { nonsense: 1 }, reason: 'walk test' },
  'POST /staff': person('01000000099'),
  'PATCH /staff/{id}': { version: 1, name: 'DEMO', roles: ['finance'], areaIds: [] },
  'POST /staff/{id}/phone': { version: 1, phone: '01000000098' },
  'POST /staff/{id}/reopen': { version: 1, ...person('01000000098') },
  'POST /properties': { ...facts, source: 'collector', measures, offers: [] },
  'PATCH /properties/{id}': { ...facts, version: 1 },
  'PUT /properties/{id}/components': {
    version: 1,
    components: [{ ...measures, id: null, name: 'A', kind: 'unit' }],
    facilities: [],
  },
  'POST /properties/{id}/scopes': { operation: 'rent', part: null, price: null },
  'POST /properties/{id}/scopes/{scopeId}/price': { price: '1' },
  'POST /properties/{id}/submit': { version: 1 },
  'POST /properties/{id}/reopen': { version: 1, reason: 'DEMO' },
  'POST /properties/{id}/reviews': { version: 1, decision: 'return', notes: 'DEMO' },
  'POST /properties/{id}/source-changes': { source: 'owner', staffId: null, reason: 'DEMO' },
  'POST /source-changes/{id}/decide': { approve: true },
  'POST /properties/{id}/listings': { scopeId: NOBODY },
  'POST /listings/{id}/price': { price: '1' },
  'POST /listings/{id}/publish': { version: 1, ownerAgreed: true },
  'POST /leads': {
    name: 'DEMO',
    phone: '01000000097',
    source: 'phone',
    informed: true,
    listingRef: 'L-0000-000000',
    operation: 'rent',
    segment: 'industrial',
    types: [],
    areas: [],
    minArea: null,
    maxArea: null,
    budget: null,
    activity: null,
    start: null,
  },
  'POST /leads/{id}/activities': { kind: 'note', body: 'DEMO', followUp: null },
  'POST /leads/{id}/close': { version: 1, reason: 'other', note: null },
  'POST /leads/{id}/qualify': { version: 1, note: null },
  'POST /leads/{id}/assign': { staffId: NOBODY },
  'POST /leads/{id}/viewings': {
    date: '2030-01-01',
    time: '10:00',
    meetingPoint: 'DEMO square',
    listingRef: null,
  },
  'POST /leads/{id}/owner-release': { clientType: 'company', activity: 'DEMO trade' },
  'POST /objections/{id}/decide': { remove: false, reason: 'DEMO reason' },
  'POST /completion-reports/{id}/close': { reason: 'DEMO reason' },
  'POST /claims': { requestNo: 'LD-DEMO', reportId: null, reason: 'DEMO reason' },
  'POST /claims/{id}/withdraw': { reason: 'DEMO reason' },
  'POST /leads/{id}/viewing-times': {
    times: [{ date: '2030-01-01', time: '10:00' }],
    meetingPoint: 'DEMO square',
  },
  'POST /viewings/{id}/change': {
    version: 1,
    date: '2030-01-01',
    time: '10:00',
    meetingPoint: 'DEMO square',
  },
  'POST /viewings/{id}/cancel': { version: 1, reason: 'other', note: null },
  'POST /viewings/{id}/attendance': { code: '123456' },
  'POST /leads/{id}/acknowledgment/complete': { method: 'paper', note: 'DEMO' },
  'POST /leads/{id}/prior-knowledge': { accept: true, reason: 'DEMO' },
  'POST /staff/{id}/hand-over': { to: NOBODY },
  'POST /leads/{id}/documented-agreements': {
    value: '12000000',
    months: 36,
    clientAgreedOn: '2026-12-29',
    ownerAgreedOn: '2026-12-29',
    documentId: null,
    messageChannel: 'whatsapp',
    messageOn: '2026-12-29',
    messageText: 'DEMO both sides agreed',
  },
  'POST /deals': { agreementId: NOBODY },
  'POST /deals/{id}/costs': { kind: 'other', amount: '1', note: null },
  'POST /deal-costs/{id}/reversals': { reason: 'DEMO reason' },
  'PUT /reports/ad-spend': { month: '2026-01-01', areaId: NOBODY, amount: '1' },
  'PUT /owner/properties/{id}/site-access': {
    personName: 'DEMO',
    personPhone: '01012345678',
    days: [0],
    from: '09:00',
    to: '16:00',
    expiresOn: '2030-01-01',
  },
  'POST /owner/properties/{id}/site-access/state': { stopped: true },
  'POST /commission-lines/{id}/approve': {
    version: 1,
    contractVersionId: NOBODY,
    sessionConfirmed: true,
    clauseConfirmed: true,
  },
  'POST /commission-lines/{id}/receipts': {
    contractVersionId: NOBODY,
    amount: '1',
    paidOn: '2027-01-01',
    method: 'DEMO',
    invoiceNo: 'DEMO',
    documentId: NOBODY,
  },
  'POST /receipts/{id}/reversals': { reason: 'DEMO reason' },
  'POST /money-back-requests/{id}/decision': { approve: true },
  'POST /commission-lines/{id}/settlement': { version: 1, decision: 'keep', reason: 'DEMO' },
  'POST /deals/{id}/contract-versions': {
    version: 1,
    documentId: NOBODY,
    value: '1',
    valueReviewed: true,
    endsOn: null,
    sessionNote: null,
  },
  'POST /deals/{id}/payment-proof': {
    version: 1,
    documentId: NOBODY,
    amount: '1',
    paidOn: '2026-01-01',
  },
  'POST /deals/{id}/confirm-completion': { version: 1, contractVersionId: NOBODY },
  'POST /deals/{id}/early-termination': { version: 1, on: '2027-01-01', reason: 'DEMO left' },
  'POST /deals/{id}/move-to-documentation': { version: 1 },
  'POST /deals/{id}/cancel': { version: 1, reason: 'DEMO reason' },
  'POST /deals/{id}/not-completed': { version: 1, reason: 'DEMO reason' },
  'POST /properties/{id}/owner-consent/send': { operation: 'sale' },
  'POST /properties/{id}/owner-consent/record': {
    operation: 'sale',
    answer: 'verbal',
    note: 'DEMO',
  },
  'POST /properties/{id}/agreements': {
    operation: 'sale',
    documentId: NOBODY,
    rate: '1.25',
    endsOn: '2030-01-01',
    allProperties: false,
  },
  'POST /properties/{id}/agreements/{agreementId}/end': { kind: 'revoked', reason: 'DEMO' },
  'POST /properties/{id}/representations': {
    name: 'DEMO',
    phone: '+201000000999',
    registrationNo: 'DEMO',
  },
  'POST /properties/{id}/broker-terms': {
    representationId: NOBODY,
    acceptedBy: 'DEMO',
    evidence: 'DEMO',
  },
  'POST /properties/{id}/owner-checks': { confirmed: true, note: null },
};

describe('every endpoint with every role (07-rbac-matrix.md §4)', () => {
  it('knows the access rule of every endpoint', async () => {
    const response = await api.app.request(`${STAFF}/api/v1/openapi.json`);
    const { paths } = await response.json<{ paths: Record<string, object> }>();
    const served = Object.entries(paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m.toUpperCase()} ${path.replace('/api/v1', '')}`),
    );
    expect(served.sort()).toEqual(Object.keys(ACCESS).sort());
  });

  it('allows exactly what the matrix allows', async () => {
    const browsers = new Map<StaffRole, Browser>();
    for (const [i, role] of STAFF_ROLES.entries()) {
      const phone = `+20100000005${i}`;
      await api.db.staff(phone, role);
      await api.db.admin(
        `update app.accounts set auth_user_id = null where contact_id =
         (select id from app.contacts where phone_e164 = $1)`,
        [phone],
      );
      browsers.set(role, await signIn(phone));
    }
    // Everyone covers one area, so that an area can refuse nobody here.
    await api.db.admin(
      `insert into app.staff_areas (staff_id, area_id)
       select s.id, a.id from app.staff s, app.areas a where a.code = '10th-of-ramadan'`,
    );
    const [area] = await api.db.admin<{ id: string }>(
      `select id from app.areas where code = '10th-of-ramadan'`,
    );
    const wrong: string[] = [];
    for (const [endpoint, access] of Object.entries(ACCESS)) {
      if (access === 'public' || access === 'self') continue;
      const [method, path] = endpoint.split(' ') as [string, string];
      const query =
        endpoint === 'POST /listings/{id}/photos'
          ? `?documentId=${NOBODY}`
          : endpoint === 'GET /viewings'
            ? '?from=2030-01-01'
            : endpoint === 'GET /prospects'
              ? '?kind=referral'
              : endpoint === 'GET /reports/sales'
                ? '?from=2030-01-01&to=2030-01-31'
                : endpoint === 'GET /reports/incentive-data'
                  ? '?month=2030-01-01'
                  : '';
      const target = path.replaceAll(/\{\w+\}/g, NOBODY) + query;
      const body =
        endpoint === 'POST /properties' || endpoint === 'POST /threads'
          ? { ...(BODIES[endpoint] as object), areaId: area!.id }
          : BODIES[endpoint];
      const key = { 'idempotency-key': NOBODY };
      for (const [role, browser] of browsers) {
        const { code } = await browser.call(method, target, body, key);
        const held: Partial<Record<string, string>> = ROLE_PERMISSIONS[role];
        // D-12: the export is of everyone, so both permissions are needed, over everything.
        const allowed =
          endpoint === 'GET /reports/incentive-data'
            ? [access].flat().every((p) => held[p] === 'all')
            : [access].flat().some((p) => p in held);
        if (allowed === (code === 'FORBIDDEN')) wrong.push(`${role} ${endpoint}: ${code}`);
      }
      const stranger = await api.browser(STAFF).call(method, target, body, key);
      if (stranger.status !== 401) wrong.push(`no session ${endpoint}: ${stranger.status}`);
    }
    expect(wrong).toEqual([]);
  });
});
