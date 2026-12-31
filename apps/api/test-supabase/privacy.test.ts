import type { PrivacyPage } from '@madar/contracts';
import { beforeAll, expect, it } from 'vitest';
import { type Browser, PUBLIC, STAFF } from '../test/support';
import { addAuthenticator, addStaffMember, api, browser, db, logs, newPhone } from './real';

/** On a real Supabase: anonymising removes the login, and two decisions at once count once. */
async function executive() {
  const phone = newPhone();
  addStaffMember(phone, 'executive');
  const b = browser(STAFF);
  await b.login(api, phone, 'staff_login');
  await addAuthenticator(b);
  return b;
}
let first: Browser, second: Browser;
let privacy: string;

beforeAll(async () => {
  [first, second] = [await executive(), await executive()];
  privacy = (await db.asVisitor<{ id: string }>('content', { p_kind: 'privacy' })).id;
}, 120_000);

it('anonymises once, ends the session, and lets the number start again', async () => {
  const phone = newPhone();
  const person = browser(PUBLIC);
  await person.login(api, phone, 'customer_login', privacy);
  expect((await person.call('GET', '/me/data')).status, logs.join('\n')).toBe(200);
  expect((await person.call('POST', '/me/erasure-request', {})).status).toBe(200);

  const page = await first.call<PrivacyPage>('GET', '/privacy-requests');
  const { id } = page.data.requests.find((r) => r.phone === phone)!;
  const decide = (who: Browser) =>
    who.call('POST', `/privacy-requests/${id}/decide`, { verdict: 'erased' });
  const answers = await Promise.all([decide(first), decide(second)]);
  expect(answers.map((a) => a.status).sort(), logs.join('\n')).toEqual([200, 409]);
  expect(logs.join('\n')).not.toContain('privacy.login_not_removed');
  expect((await person.call('GET', '/me/account')).status).not.toBe(200);

  const again = browser(PUBLIC);
  expect((await again.login(api, phone, 'customer_login', privacy)).status, logs.join('\n')).toBe(
    200,
  );
  expect((await again.call('GET', '/me/account')).data).toMatchObject({ phone, roles: [] });
});
