import type { MyPrivacy, PrivacyPage, PrivacyView } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { pdf } from './files';
import { addStaff, type Browser, PUBLIC, signInStaff, TestApi } from './support';

/** A name and a number that nothing else in the database holds, so that a copy can be found. */
const NAME = 'Zzqx Uniqueperson';
const PHONE = '+201099911122';
const DIGITS = PHONE.slice(1);
const LOCAL = `0${PHONE.slice(3)}`;

let api: TestApi;
let boss: Browser;
let hoda: Browser;
let person: Browser;
let privacy: string;

beforeAll(async () => {
  api = await TestApi.create();
  await addStaff(api, '+201000000001', 'executive');
  await addStaff(api, '+201000000002', 'coordinator');
  privacy = await api.db.privacyText();
  boss = await signInStaff(api, '+201000000001');
  hoda = await signInStaff(api, '+201000000002');

  const form = {
    key: crypto.randomUUID(),
    name: NAME,
    phone: LOCAL,
    privacyVersionId: privacy,
    operation: 'rent',
    segment: 'industrial',
    types: ['warehouse'],
    areas: ['10th-of-ramadan'],
    minArea: null,
    maxArea: null,
    budget: null,
    activity: `DEMO storage for ${NAME}`,
    start: null,
  };
  await api.browser(PUBLIC).call('POST', '/public/requests', form);
  person = api.browser(PUBLIC);
  await person.login(api, PHONE, 'customer_login', privacy);
  await person.call('POST', '/me/roles', { role: 'referrer', name: NAME });

  // What reaches us from outside: an answer to a message, and a webhook not yet read.
  await api.db.admin(
    `insert into app.message_replies (provider_id, sender, body, at) values ('reply-1', $1, $2, now())`,
    [DIGITS, `I am ${NAME}`],
  );
  await api.db.admin(
    `insert into app.webhook_events (provider, event_key, data) values ('meta', 'waiting-1', $1)`,
    [JSON.stringify({ from: DIGITS, profile: NAME })],
  );
});

/** Every text of every column of every table that still names the person. */
async function traces(): Promise<string[]> {
  const columns = await api.db.admin<{ t: string; c: string }>(
    `select table_name as t, column_name as c from information_schema.columns
     where table_schema = 'app' and data_type in ('text', 'jsonb', 'ARRAY')
       and is_generated = 'NEVER' order by 1, 2`,
  );
  const found: string[] = [];
  for (const { t, c } of columns) {
    const [row] = await api.db.admin<{ n: number }>(
      `select count(*)::int as n from app."${t}" where "${c}"::text like any ($1::text[])`,
      [[`%${NAME}%`, `%${DIGITS}%`, `%${LOCAL}%`]],
    );
    if (row!.n > 0) found.push(`${t}.${c}`);
  }
  return found;
}

const view = async (id: string) =>
  (await boss.call<PrivacyView>('GET', `/privacy-requests/${id}`)).data;

describe("a person's own data", () => {
  it('gives them their copy, without anyone else or anything internal', async () => {
    const reply = await person.call<Record<string, unknown>>('GET', '/me/data');
    expect(reply.status, api.logs.join('\n')).toBe(200);
    expect(reply.data).toMatchObject({
      account: { phone: PHONE, name: NAME },
      requests: [{ name: NAME }],
      roleRequests: [{ subject: 'referrer', name: NAME }],
      replies: [{ text: `I am ${NAME}` }],
    });
    expect(JSON.stringify(reply.data)).not.toMatch(/\+201000000001|\+201000000002|assignee/);
    expect((await hoda.call('GET', '/me/data')).status).toBe(403);
    expect((await api.browser(PUBLIC).call('GET', '/me/data')).status).toBe(401);
  });

  it('limits how often the copy is taken', async () => {
    for (let i = 0; i < 4; i++) expect((await person.call('GET', '/me/data')).status).toBe(200);
    expect((await person.call('GET', '/me/data')).code).toBe('RATE_LIMITED');
  });

  it('anonymises on request, once nothing is open, and keeps only the listed evidence', async () => {
    expect((await person.call('POST', '/me/erasure-request', {})).status).toBe(200);
    expect((await person.call('POST', '/me/erasure-request', {})).code).toBe('ALREADY_REQUESTED');
    expect((await person.call<MyPrivacy>('GET', '/me/privacy')).data.request).toMatchObject({
      state: 'pending',
    });

    // The coordinator takes requests from clients but does not decide this.
    expect((await hoda.call('GET', '/privacy-requests')).status).toBe(403);
    const list = await boss.call<PrivacyPage>('GET', '/privacy-requests');
    expect(list.data.requests).toMatchObject([{ name: NAME, phone: PHONE, state: 'pending' }]);
    const id = list.data.requests[0]!.id;

    expect((await view(id)).blockers).toEqual(['OPEN_LEAD', 'PENDING_VERIFICATION']);
    const erase = () => boss.call('POST', `/privacy-requests/${id}/decide`, { verdict: 'erased' });
    expect((await erase()).code).toBe('ERASURE_BLOCKED');
    expect(await traces()).toContain('contacts.name');

    await api.db.admin(`update app.leads set stage = 'closed', close_reason =
      (select code from app.close_reasons limit 1)`);
    const roles = await boss.call<{ requests: { id: string }[] }>('GET', '/role-verifications');
    const rejected = { verdict: 'rejected', reason: 'DEMO not needed' };
    const request = `/role-verifications/${roles.data.requests[0]!.id}`;
    api.scanner = {
      // Reads the whole file, as a real scanner does: its fingerprint is taken on the way.
      scan: async (file) => {
        await new Response(file).arrayBuffer();
        return {
          verdict: 'clean',
          finding: null,
          engine: 'DEMO',
          signaturesAt: new Date().toISOString(),
        };
      },
    };
    const card = await boss.call<{ id: string }>(
      'POST',
      `/documents/uploads?recordType=verification&recordId=${roles.data.requests[0]!.id}&kind=national_id`,
      pdf(),
      { 'content-type': 'application/pdf' },
    );
    expect(card.status, api.logs.join('\n')).toBe(200);
    await boss.call('POST', `/documents/${card.data.id}/finalize`, {});
    const open = () => boss.call('GET', `/documents/${card.data.id}/url`);
    expect((await open()).status, api.logs.join('\n')).toBe(200);
    await boss.call('POST', `/role-verifications/${roles.data.requests[0]!.id}/decide`, rejected);
    expect(await view(id)).toMatchObject({
      blockers: [],
      preview: { erased: { requests: 1 }, kept: { roleRequests: 1 } },
    });

    api.auth.removalWorks = false;
    expect((await erase()).status, api.logs.join('\n')).toBe(200);
    api.auth.removalWorks = true;
    expect(api.logs.join('\n')).toContain('privacy.login_not_removed');
    expect((await erase()).code).toBe('REQUEST_DECIDED');

    // Insert-only rows: what was asked for a role, and the count of codes sent.
    expect(await traces()).toEqual(['otp_sends.phone_e164', 'verification_requests.claimed_name']);
    expect(await view(id)).toMatchObject({
      state: 'erased',
      name: null,
      phone: null,
      blockers: [],
      preview: { kept: { roleRequests: 1, identityPapers: 1 } },
    });
    // D-113: the card is kept and listed, and nobody opens it again.
    expect((await boss.call('GET', request)).data).toMatchObject({
      documents: [{ id: card.data.id, state: 'erased' }],
    });
    expect((await open()).code).toBe('DOCUMENT_ERASED');
    // The old session is over, and the screens that showed the person still open.
    // Refused although its login could not be removed: the account itself is closed.
    expect((await person.call('GET', '/me/account')).status).toBe(403);
    expect((await hoda.call('GET', '/leads')).status).toBe(200);
    const [lead] = (await hoda.call<{ leads: { id: string }[] }>('GET', '/leads?stage=closed')).data
      .leads;
    if (lead) expect((await hoda.call('GET', `/leads/${lead.id}`)).status).toBe(200);
    expect(
      (await boss.call('GET', `/role-verifications/${roles.data.requests[0]!.id}`)).status,
    ).toBe(200);
  });

  it('treats the same number afterwards as a new person', async () => {
    const again = api.browser(PUBLIC);
    const reply = await again.login(api, PHONE, 'customer_login', privacy);
    expect(reply.status, api.logs.join('\n')).toBe(200);
    expect((await again.call('GET', '/me/account')).data).toMatchObject({
      phone: PHONE,
      roles: [],
    });
    expect((await again.call<MyPrivacy>('GET', '/me/privacy')).data.request).toBeNull();
  });
});
