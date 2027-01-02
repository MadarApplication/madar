import type { BrokerPortal, MyReferrals, OwnerRepresentations } from '@madar/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { addStaff, type Browser, PUBLIC, TestApi, testEnv } from './support';

/** A broker adds an owner's property, and the owner answers with a code of their own. */
const BROKER = '+201200000031';
const OWNER = '+201100000032';
const PLAIN = '+201200000033';

let api: TestApi;
let broker: Browser, owner: Browser, plain: Browser;
let areaId: string;

beforeAll(async () => {
  api = await TestApi.create({ ...testEnv, PORTALS: 'on' });
  await addStaff(api, '+201000000002', 'system_reviewer');
  areaId = (
    await api.db.admin<{ id: string }>(`select id from app.areas where code = '10th-of-ramadan'`)
  )[0]!.id;
  const privacy = await api.db.privacyText();
  [broker, owner, plain] = [api.browser(PUBLIC), api.browser(PUBLIC), api.browser(PUBLIC)];
  await broker.login(api, BROKER, 'customer_login', privacy);
  await owner.login(api, OWNER, 'customer_login', privacy);
  await plain.login(api, PLAIN, 'customer_login', privacy);
  // A reviewer approved the register paper (module role verification).
  await api.db.admin(
    `with a as (select a.id from app.accounts a join app.contacts c on c.id = a.contact_id
       where c.phone_e164 = $1),
     g as (insert into app.account_roles (account_id, role) select id, 'broker' from a),
     r as (insert into app.verification_requests (account_id, subject, claimed_name,
         registration_no) select id, 'broker', 'DEMO Broker', 'DEMO-1' from a returning id)
     insert into app.verification_decisions (request_id, verdict, expires_on, decided_by)
     select r.id, 'approved', '2030-01-01', s.id from r, app.staff s limit 1`,
    [BROKER],
  );
});

const form = () => ({
  type: 'warehouse',
  areaId,
  name: 'DEMO Broker store',
  ownerName: 'DEMO Owner',
  ownerPhone: '٠١١٠٠٠٠٠٠٣٢',
  ownerInformed: true,
  landM2: null,
  specs: {},
  buildings: null,
  measures: { areaM2: 900, heightM: null, powerKva: null, loadingDoors: null, frontageM: null },
  offers: [{ operation: 'rent', price: '5000000' }],
  division: null,
});
const add = (b: Browser) =>
  b.call<{ id: string }>('POST', '/broker/properties', form(), {
    'idempotency-key': crypto.randomUUID(),
  });
const portal = (b: Browser) => b.call<BrokerPortal>('GET', '/broker/portal');
const waiting = async () =>
  (await owner.call<OwnerRepresentations>('GET', '/owner/representations')).data.requests;

describe('the broker portal', () => {
  it('BR-32: answers only a registered broker', async () => {
    expect((await portal(plain)).status).toBe(403);
    expect((await add(plain)).status).toBe(403);
    const mine = await plain.call<MyReferrals>('GET', '/me/referrals');
    expect(mine.data).toEqual({ broker: false, referrals: [] });
  });

  it('BR-35: the owner’s yes needs the code sent to them for that request', async () => {
    const made = await add(broker);
    expect(made.status, api.logs.join('\n')).toBe(200);
    expect((await portal(broker)).data.properties).toMatchObject([
      { representation: 'waiting', name: 'DEMO Broker store' },
    ]);
    const [request] = await waiting();
    const path = `/owner/representations/${request!.id}`;
    expect((await plain.call('POST', `${path}/code`)).status).toBe(404);

    const sent = await owner.call<{ challengeId: string }>('POST', `${path}/code`);
    expect(sent.status, api.logs.join('\n')).toBe(200);
    const code = api.lastCode(OWNER);
    const { challengeId } = sent.data;
    // The same code does not open a session.
    const login = await api
      .browser(PUBLIC)
      .call('POST', '/otp/verify', { challengeId, purpose: 'customer_login', phone: OWNER, code });
    expect(login.status).toBe(422);
    const wrong = await owner.call('POST', `${path}/answer`, {
      agree: true,
      challengeId,
      code: code === '000000' ? '000001' : '000000',
    });
    expect(wrong.status).toBe(422);
    const yes = await owner.call('POST', `${path}/answer`, { agree: true, challengeId, code });
    expect(yes.status, api.logs.join('\n')).toBe(200);
    expect(await waiting()).toEqual([]);
    expect((await portal(broker)).data.properties[0]!.representation).toBe('confirmed');
    // BR-36: nothing of the owner comes back to the broker.
    expect(JSON.stringify((await portal(broker)).data)).not.toMatch(/DEMO Owner|1100000032/);
  });
});
