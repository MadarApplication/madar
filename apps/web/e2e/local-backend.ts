/**
 * A stand-in for Supabase, for browser tests on a machine without Docker. The Data API part runs
 * the real migrations and functions in an in-process PostgreSQL. The Auth part only imitates the
 * few endpoints we call, so passing tests here do NOT prove behaviour of the real Auth server.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { type Caller, TestDatabase, totp } from '../../../supabase/tests/harness.ts';

export const DEMO = {
  staff: {
    '+201000000001': ['executive'],
    '+201000000002': ['data_collector'],
    '+201000000003': ['coordinator'],
    '+201000000004': ['executive'],
  } as Record<string, string[]>,
};

const DEMO_NAMES: Record<string, string> = {
  '+201000000001': 'تجربة سلمى',
  '+201000000002': 'تجربة عمرو',
  '+201000000003': 'تجربة هدى',
  '+201000000004': 'تجربة كريم',
};

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

interface User {
  id: string;
  email: string;
  factors: { id: string; factor_type: 'totp'; status: 'verified' | 'unverified'; secret: string }[];
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
type Claims = { sub: string; aal: 'aal1' | 'aal2' };

export async function startLocalBackend(port: number): Promise<void> {
  const db = await TestDatabase.create();
  await db.pg.exec(readFileSync(new URL('../../../supabase/seed.sql', import.meta.url), 'utf8'));
  const users = new Map<string, User>();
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
        if (!factor || body.code !== totp(factor.secret))
          return [422, { error_code: 'mfa_verification_failed', msg: 'wrong' }];
        factor.status = 'verified';
        return [200, session({ sub: me!.id, aal: 'aal2' })];
      default:
        return [404, { msg: `not imitated: ${method} ${path}` }];
    }
  }

  createServer((request, response) => {
    const { pathname } = new URL(request.url!, 'http://local');
    const chunks: Buffer[] = [];
    request.on('data', (c: Buffer) => chunks.push(c));
    request.on('end', () => {
      void (async () => {
        let status = 200;
        let answer: unknown;
        try {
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
