import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppContext, Surface } from '../context';
import type { Session } from '../gateways/ports';
import { ApiError } from './api-error';

const HOUR = 3600;
const DAY = 24 * HOUR;
// The `__Host-` prefix makes browsers insist on HTTPS, path "/" and no other subdomain.
const HOST_ONLY = {
  prefix: 'host',
  path: '/',
  secure: true,
  httpOnly: true,
  sameSite: 'Lax',
} as const;
const LIFETIME: Record<Surface, number> = { public: 30 * DAY, staff: 12 * HOUR };

export function writeSession(c: Context<AppContext>, session: Session): void {
  const options = { ...HOST_ONLY, maxAge: LIFETIME[c.var.surface] };
  setCookie(c, 'access', session.accessToken, options);
  setCookie(c, 'refresh', session.refreshToken, options);
}

export function clearSession(c: Context<AppContext>): void {
  deleteCookie(c, 'access', HOST_ONLY);
  deleteCookie(c, 'refresh', HOST_ONLY);
}

/** The session as sent by the browser, or an error. The database decides whether it is genuine. */
export function requireSession(c: Context<AppContext>): Session {
  const accessToken = getCookie(c, 'access', 'host');
  const refreshToken = getCookie(c, 'refresh', 'host');
  if (!accessToken || !refreshToken) throw new ApiError('UNAUTHENTICATED');
  if (hasExpired(accessToken)) throw new ApiError('SESSION_EXPIRED');
  return { accessToken, refreshToken };
}

export const readRefreshToken = (c: Context<AppContext>) => getCookie(c, 'refresh', 'host');
export const readAccessToken = (c: Context<AppContext>) => getCookie(c, 'access', 'host');

/** A stable, random mark for one browser. Used only to count codes per device (BR-66). */
export function deviceId(c: Context<AppContext>): string {
  const known = getCookie(c, 'device', 'host');
  if (known && /^[0-9a-f-]{36}$/.test(known)) return known;
  const id = crypto.randomUUID();
  setCookie(c, 'device', id, { ...HOST_ONLY, maxAge: 365 * DAY });
  return id;
}

/** Reads the expiry without checking the signature: it only chooses which error to show. */
function hasExpired(token: string): boolean {
  try {
    const payload = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload)) as { exp?: number };
    return typeof exp !== 'number' || exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}
