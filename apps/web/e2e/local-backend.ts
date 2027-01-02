/**
 * A stand-in for Supabase, for browser tests on a machine without Docker. The Data API part runs
 * the real migrations and functions in an in-process PostgreSQL. The Auth part only imitates the
 * few endpoints we call, and so do Storage and the malware scanner. Passing tests here do NOT prove
 * how the real ones behave: `test:supabase` does that.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { type Caller, TestDatabase, totp } from '../../../supabase/tests/harness.ts';
import { startFakeClamd } from '../../api/test/fake-clamd.ts';

/** A draft that the browser tests upload papers to. */
export const DEMO_PROPERTY = '00000000-0000-4000-8000-00000000000a';

/** Verified and on offer, with private facts that must never reach the public site. */
export const DEMO_VERIFIED = '00000000-0000-4000-8000-00000000000b';
export const PRIVATE_FACTS = [
  'PRIVATE-ADDRESS-7',
  'PRIVATE-PLOT-91',
  'PRIVATE-OWNER-NAME',
  'PRIVATE-PROPERTY-NAME',
];

export const DEMO = {
  staff: {
    '+201000000001': ['executive'],
    '+201000000002': ['data_collector'],
    '+201000000003': ['coordinator'],
    '+201000000004': ['executive'],
    '+201000000005': ['sales_manager'],
    '+201000000006': ['system_reviewer'],
    '+201000000007': ['executive', 'sales_manager'],
    '+201000000008': ['data_collector'],
    '+201000000010': ['executive'],
    '+201000000012': ['sales_manager'],
    // Both, so that one sign-in covers the inbox, the claim and the hand-over. No more people:
    // the team list shows twelve to a page.
    '+201000000013': ['coordinator', 'executive'],
    // Confirms a completion that someone else ran (BR-24).
    '+201000000014': ['coordinator'],
    '+201000000015': ['finance'],
    '+201000000016': ['executive'],
    '+201000000017': ['executive'],
  } as Record<string, string[]>,
};

const DEMO_NAMES: Record<string, string> = {
  '+201000000001': 'سلمى تجربة',
  '+201000000002': 'عمرو تجربة',
  '+201000000003': 'هدى تجربة',
  '+201000000004': 'كريم تجربة',
  '+201000000005': 'نهى تجربة',
  '+201000000006': 'دينا تجربة',
  '+201000000007': 'ليلى تجربة',
  '+201000000008': 'سيف تجربة',
  '+201000000010': 'ماجد تجربة',
  '+201000000012': 'رنا تجربة',
  '+201000000013': 'هبة تجربة',
  '+201000000014': 'ياسمين تجربة',
  '+201000000015': 'وائل تجربة',
  '+201000000016': 'يحيى تجربة',
  '+201000000017': 'يوسف تجربة',
};

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

interface User {
  id: string;
  email: string;
  factors: { id: string; factor_type: 'totp'; status: 'verified' | 'unverified'; secret: string }[];
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** A download name marks a file. Everything else is JSON. */
type Answer = [status: number, content: unknown, download?: string];
type Claims = { sub: string; aal: 'aal1' | 'aal2' };

export async function startLocalBackend(port: number): Promise<void> {
  const db = await TestDatabase.create();
  await db.pg.exec(readFileSync(new URL('../../../supabase/seed.sql', import.meta.url), 'utf8'));
  const users = new Map<string, User>();
  // Belongs to someone who has no login here, so that everyone else may review it.
  await db.property(await db.staff('+201000000009', 'data_collector'), {
    id: DEMO_PROPERTY,
    area: 'nasr-city',
  });
  await db.property(await db.staff('+201000000011', 'data_collector'), {
    id: DEMO_VERIFIED,
    area: 'nasr-city',
    state: 'verified',
  });
  const [address, plot, owner, name] = PRIVATE_FACTS;
  await db.admin(
    `update app.components set area_m2 = 1200, height_m = 7, loading_doors = 4, power_kva = 150
     where property_id = $1`,
    [DEMO_VERIFIED],
  );
  await db.admin(`update app.properties set name = $2 where id = $1`, [DEMO_VERIFIED, name]);
  await db.admin(
    `update app.property_private set address = $2, plot = $3, owner_name = $4
     where property_id = $1`,
    [DEMO_VERIFIED, address, plot, owner],
  );
  await db.admin(
    `with c as (insert into app.contacts (phone_e164) values ('+201155550000') returning id)
     update app.property_private set owner_contact_id = c.id, owner_informed_at = now() from c
     where property_id = $1`,
    [DEMO_VERIFIED],
  );
  await db.admin(
    `with s as (
       insert into app.scopes (property_id, operation, whole, price_piastres, price_at)
       values ($1, 'sale', true, 9500000000, now()) returning id, property_id)
     insert into app.scope_components (scope_id, component_id, property_id)
     select s.id, c.id, s.property_id from s join app.components c using (property_id)`,
    [DEMO_VERIFIED],
  );
  await db.admin(`update app.staff set active = false, deactivated_at = now()`);
  await db.admin(`update app.property_private set represented = true`);
  for (const [phone, roles] of Object.entries(DEMO.staff)) {
    await db.staff(phone, ...roles);
    // The first login must create the link itself, as in real use.
    await db.admin(`update app.accounts set auth_user_id = null`);
    await db.admin(`update app.contacts set name = $2 where phone_e164 = $1`, [
      phone,
      DEMO_NAMES[phone],
    ]);
  }
  // A collector always has an area (BR-72).
  await db.admin(`insert into app.staff_areas (staff_id, area_id)
    select sr.staff_id, a.id from app.staff_roles sr, app.areas a
    where sr.role = 'data_collector' and a.code = '10th-of-ramadan'`);
  await startFakeClamd(3310);
  const files = new Map<string, { type: string; bytes: Buffer }>();
  const fileTokens = new Map<string, { path: string; until: number }>();
  const linkTokens = new Map<string, string>();
  const refreshTokens = new Map<string, Claims>();

  const session = (claims: Claims) => {
    const refresh_token = randomBytes(12).toString('hex');
    refreshTokens.set(refresh_token, claims);
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const user = publicUser([...users.values()].find((u) => u.id === claims.sub)!);
    const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ ...claims, exp, role: 'authenticated' })}.c2ln`;
    return {
      access_token,
      refresh_token,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: exp,
      user,
    };
  };
  const publicUser = ({ factors, ...user }: User) => ({
    ...user,
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
    factors: factors.map(({ id, factor_type, status }) => ({ id, factor_type, status })),
  });

  async function rest(path: string, body: Record<string, unknown>, caller: Caller) {
    const fn = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(path)?.[1];
    if (!fn) {
      const view = /^\/rest\/v1\/(areas|property_types)$/.exec(path)?.[1];
      if (!view) throw new Error(`not imitated: ${path}`);
      return db.as(caller, `select * from api.${view}`);
    }
    const names = Object.keys(body);
    const args = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
    const values = Object.values(body).map((v) =>
      v !== null && typeof v === 'object' ? JSON.stringify(v) : v,
    );
    return (await db.as(caller, `select api.${fn}(${args}) as r`, values))[0]!.r;
  }

  function auth(method: string, path: string, body: Record<string, string>, claims: Claims | null) {
    const me = claims && [...users.values()].find((u) => u.id === claims.sub);
    const userId = /^\/admin\/users\/([^/]+)/.exec(path)?.[1];
    const target = [...users.values()].find((u) => u.id === userId);
    const factorId = /^\/factors\/([^/]+)/.exec(path)?.[1];
    const factor = me?.factors.find((f) => f.id === factorId);
    switch (`${method} ${path.replace(/\/(factors|users)\/[^/]+/, '/$1/:id')}`) {
      case 'POST /admin/users':
        if (users.has(body.email!))
          return [422, { code: 'email_exists', error_code: 'email_exists', msg: 'exists' }];
        users.set(body.email!, { id: randomUUID(), email: body.email!, factors: [] });
        return [200, publicUser(users.get(body.email!)!)];
      case 'GET /admin/users/:id':
        return target
          ? [200, publicUser(target)]
          : [404, { error_code: 'user_not_found', msg: 'unknown' }];
      case 'DELETE /admin/users/:id':
        users.delete(target!.email);
        for (const [t, claimed] of refreshTokens)
          if (claimed.sub === userId) refreshTokens.delete(t);
        return [200, {}];
      case 'POST /admin/generate_link': {
        const hashed_token = randomBytes(16).toString('hex');
        const user = users.get(body.email!)!;
        linkTokens.set(hashed_token, user.id);
        return [
          200,
          {
            ...publicUser(user),
            hashed_token,
            action_link: '',
            email_otp: '',
            verification_type: 'magiclink',
          },
        ];
      }
      case 'POST /verify': {
        const sub = linkTokens.get(body.token_hash!);
        linkTokens.delete(body.token_hash!);
        return sub
          ? [200, session({ sub, aal: 'aal1' })]
          : [403, { error_code: 'otp_expired', msg: 'expired' }];
      }
      case 'POST /token': {
        const known = refreshTokens.get(body.refresh_token!);
        refreshTokens.delete(body.refresh_token!);
        return known
          ? [200, session(known)]
          : [400, { error_code: 'refresh_token_not_found', msg: 'unknown' }];
      }
      case 'POST /logout':
        return [204, null];
      case 'GET /user':
        return me ? [200, publicUser(me)] : [401, { error_code: 'bad_jwt', msg: 'bad' }];
      case 'DELETE /factors/:id':
        me!.factors = me!.factors.filter((f) => f.id !== factorId);
        return [200, { id: factorId }];
      case 'POST /factors': {
        if (me!.factors.length >= 2)
          return [422, { error_code: 'too_many_enrolled_mfa_factors', msg: 'limit' }];
        const secret = Array.from(randomBytes(32), (b) => BASE32[b % 32]).join('');
        const added = {
          id: randomUUID(),
          factor_type: 'totp' as const,
          status: 'unverified' as const,
          secret,
        };
        me!.factors.push(added);
        const uri = `otpauth://totp/Madar?secret=${secret}&issuer=Madar`;
        const qr_code =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><text x="80" y="76" text-anchor="middle" font-size="15">نسخة تجريبية</text><text x="80" y="100" text-anchor="middle" font-size="13">اكتب المفتاح بإيدك</text></svg>';
        return [
          200,
          { id: added.id, type: 'totp', friendly_name: '', totp: { qr_code, secret, uri } },
        ];
      }
      case 'POST /factors/:id/challenge':
        return [
          200,
          { id: randomUUID(), type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 },
        ];
      case 'POST /factors/:id/verify':
        // Like the real service, one step either side: a code typed just before the step turns counts.
        if (
          !factor ||
          ![-30_000, 0, 30_000].some((d) => body.code === totp(factor.secret, Date.now() + d))
        )
          return [422, { error_code: 'mfa_verification_failed', msg: 'wrong' }];
        factor.status = 'verified';
        return [200, session({ sub: me!.id, aal: 'aal2' })];
      default:
        return [404, { msg: `not imitated: ${method} ${path}` }];
    }
  }

  /** Only the calls that our API makes, and the signed link that a browser opens. */
  function storage(method: string, url: URL, type: string, sent: Buffer): Answer {
    const path = url.pathname.replace('/storage/v1/object/', '');
    // Storage puts the real status inside the body of a 400.
    const refused = (statusCode: string): Answer => [400, { statusCode, message: statusCode }];
    const json = () => JSON.parse(sent.toString()) as Record<string, unknown>;
    if (method === 'POST' && path === 'copy') {
      const { bucketId, sourceKey, destinationBucket, destinationKey } = json() as Record<
        string,
        string
      >;
      const file = files.get(`${bucketId}/${sourceKey}`);
      const target = `${destinationBucket}/${destinationKey}`;
      if (!file || files.has(target)) return refused(file ? '409' : '404');
      files.set(target, file);
      return [200, { Key: target }];
    }
    if (method === 'DELETE') {
      for (const key of json().prefixes as string[]) files.delete(`${path}/${key}`);
      return [200, []];
    }
    if (path.startsWith('sign/')) {
      const target = path.replace('sign/', '');
      if (method === 'POST') {
        const token = randomUUID();
        const until = Date.now() + Number(json().expiresIn) * 1000;
        fileTokens.set(token, { path: target, until });
        return [200, { signedURL: `/object/sign/${target}?token=${token}` }];
      }
      const link = fileTokens.get(url.searchParams.get('token') ?? '');
      if (link?.path !== target || link.until < Date.now()) return refused('400');
      return [200, files.get(target)!, url.searchParams.get('download')!];
    }
    if (method === 'POST') {
      if (files.has(path)) return refused('409');
      files.set(path, { type, bytes: sent });
      return [200, { Id: randomUUID(), Key: path }];
    }
    const file = files.get(path);
    return file ? [200, file, ''] : refused('404');
  }

  createServer((request, response) => {
    const url = new URL(request.url!, 'http://local');
    const { pathname } = url;
    const chunks: Buffer[] = [];
    request.on('data', (c: Buffer) => chunks.push(c));
    request.on('end', () => {
      void (async () => {
        let status = 200;
        let answer: unknown;
        try {
          // For the tests only: what the client would read in the message, which the queue sends
          // once a minute and so not within a test.
          if (pathname === '/__test/attendance-code') {
            const [found] = await db.admin<{ code: string }>(
              `select c.code from app.viewing_codes c join app.viewings w on w.id = c.viewing_id
               order by w.created_at desc limit 1`,
            );
            response.writeHead(200, { 'content-type': 'application/json' });
            return void response.end(JSON.stringify({ code: found?.code }));
          } else if (pathname === '/__test/agreement/remove') {
            // Taken away again: the deal later in the journey is one with no written agreement.
            // A reveal keeps the agreement that allowed it, so the invented one goes first.
            await db.admin('alter table app.identity_reveals disable trigger user');
            await db.admin('delete from app.identity_reveals');
            await db.admin('alter table app.identity_reveals enable trigger user');
            await db.admin('delete from app.agreements');
            return void response.end();
          } else if (pathname === '/__test/site-access/remove') {
            // Taken away again: the journey's later viewings are outside the invented hours.
            await db.admin('delete from app.site_access');
            return void response.end();
          } else if (pathname === '/__test/reveal-clause') {
            // No seeded text has the clause, which a lawyer has still to write. Invented here so
            // that the journey can show the reveal.
            await db.admin('alter table app.owner_consents disable trigger user');
            await db.admin('update app.owner_consents set identity_clause = true');
            await db.admin('alter table app.owner_consents enable trigger user');
            return void response.end();
          } else if (pathname === '/__test/agreement') {
            // The owner's written yes, as their WhatsApp answer would record it. The journey
            // takes the answer by telephone, which makes no agreement.
            await db.admin(
              `insert into app.agreements (property_id, operation, owner_phone, rate, ends_at,
                 consent_id)
               select property_id, operation, phone, rate, now() + make_interval(months => months), id
               from app.owner_consents where rate is not null and months is not null
               order by created_at desc limit 1`,
            );
            return void response.end();
          } else if (pathname.startsWith('/storage/')) {
            const type = request.headers['content-type'] ?? '';
            const [code, content, download] = storage(
              request.method!,
              url,
              type,
              Buffer.concat(chunks),
            );
            if (download === undefined) {
              response.writeHead(code, { 'content-type': 'application/json' });
              return void response.end(JSON.stringify(content));
            }
            const file = content as { type: string; bytes: Buffer };
            response.writeHead(code, {
              'content-type': file.type,
              ...(download && { 'content-disposition': `attachment; filename="${download}"` }),
            });
            return void response.end(file.bytes);
          }
          const text = Buffer.concat(chunks).toString();
          const body = (text ? JSON.parse(text) : {}) as Record<string, string>;
          const bearer = request.headers.authorization?.split('.')[1];
          const claims = bearer
            ? (JSON.parse(Buffer.from(bearer, 'base64url').toString()) as Claims)
            : null;
          if (pathname.startsWith('/rest/')) {
            const caller: Caller = claims
              ? { role: 'authenticated', sub: claims.sub, aal: claims.aal }
              : { role: request.headers.apikey === 'local-secret' ? 'service_role' : 'anon' };
            answer = await rest(pathname, body, caller);
          } else {
            [status, answer] = auth(
              request.method!,
              pathname.replace('/auth/v1', ''),
              body,
              claims,
            ) as [number, unknown];
          }
        } catch (error) {
          status = 500;
          answer = { code: 'LOCAL', message: String(error) };
        }
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(status === 204 ? undefined : JSON.stringify(answer ?? null));
      })();
    });
  }).listen(port, '127.0.0.1');
}
