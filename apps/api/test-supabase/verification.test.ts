import type { VerificationPage } from '@madar/contracts';
import { beforeAll, expect, it } from 'vitest';
import { pdf } from '../test/files';
import { type Browser, PUBLIC, STAFF } from '../test/support';
import { addAuthenticator, addStaffMember, api, browser, db, logs, newPhone } from './real';

/** On a real PostgreSQL: two reviewers decide one request at the same moment (BR-04). */
async function reviewer(role: string) {
  const phone = newPhone();
  addStaffMember(phone, role);
  const b = browser(STAFF);
  await b.login(api, phone, 'staff_login');
  await addAuthenticator(b);
  return b;
}
let dina: Browser, boss: Browser;
let privacy: string;

beforeAll(async () => {
  [dina, boss] = [await reviewer('system_reviewer'), await reviewer('executive')];
  privacy = (await db.asVisitor<{ id: string }>('content', { p_kind: 'privacy' })).id;
}, 120_000);

it('takes exactly one of two decisions made at once', async () => {
  for (let round = 0; round < 3; round += 1) {
    const visitor = browser(PUBLIC);
    await visitor.login(api, newPhone(), 'customer_login', privacy);
    const name = `DEMO Referrer ${crypto.randomUUID()}`;
    const asked = await visitor.call('POST', '/me/roles', { role: 'referrer', name });
    expect(asked.status, logs.join('\n')).toBe(200);

    const page = await dina.call<VerificationPage>('GET', '/role-verifications');
    const { id } = page.data.requests.find((r) => r.name === name)!;
    const query = `recordType=verification&recordId=${id}&kind=national_id`;
    const sent = await dina.call<{ id: string }>('POST', `/documents/uploads?${query}`, pdf(name));
    await dina.call('POST', `/documents/${sent.data.id}/finalize`);

    const decide = (who: Browser, body: object) =>
      who.call('POST', `/role-verifications/${id}/decide`, body);
    const answers = await Promise.all([
      decide(dina, { verdict: 'approved', documentIds: [sent.data.id] }),
      decide(boss, { verdict: 'rejected', reason: 'DEMO reason' }),
    ]);
    expect(answers.map((a) => a.status).sort(), logs.join('\n')).toEqual([200, 409]);
    expect(answers.find((a) => a.status === 409)!.code).toBe('REQUEST_DECIDED');
  }
});
