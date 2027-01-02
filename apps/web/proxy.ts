import { type NextRequest, NextResponse } from 'next/server';
import { LANG_COOKIE, LANG_HEADER } from './app/i18n/choice';

/**
 * Two sites from one codebase. Pages for staff live under `app/staff` and are served at the root
 * of the staff hostname; asking for `/staff` on the public site finds nothing.
 */
export function proxy(request: NextRequest) {
  const isStaff = request.nextUrl.hostname === process.env.STAFF_HOSTNAME;
  const { pathname } = request.nextUrl;
  const nonce = btoa(crypto.randomUUID());
  const headers = new Headers(request.headers);
  const policy = contentSecurityPolicy(nonce, isStaff);
  // Next.js reads the nonce from this request header and puts it on its own scripts.
  headers.set('content-security-policy', policy);
  // English is for the staff workspace only (D-31).
  const english = isStaff && request.cookies.get(LANG_COOKIE)?.value === 'en';
  headers.set(LANG_HEADER, english ? 'en' : 'ar');

  const target = request.nextUrl.clone();
  if (isStaff) target.pathname = `/staff${pathname === '/' ? '' : pathname}`;
  else if (/^\/staff(\/|$)/.test(pathname)) target.pathname = '/not-found';

  const response = NextResponse.rewrite(target, { request: { headers } });
  response.headers.set('content-security-policy', policy);
  // Only this hostname: what else lives under the domain is decided with deployment.
  response.headers.set('strict-transport-security', 'max-age=31536000');
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  response.headers.set('permissions-policy', 'camera=(self), geolocation=(self), microphone=()');
  if (isStaff) response.headers.set('x-robots-tag', 'noindex, nofollow');
  return response;
}

function contentSecurityPolicy(nonce: string, isStaff: boolean): string {
  // The development server injects its own scripts and talks over a WebSocket.
  const dev = process.env.NODE_ENV === 'development';
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // Radix positions menus and locks scrolling with inline styles.
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data:`,
    `font-src 'self'`,
    `connect-src 'self'${dev ? ' ws:' : ''}`,
    // The Turnstile widget of the public forms is a frame from Cloudflare.
    ...(isStaff ? [] : [`frame-src https://challenges.cloudflare.com`]),
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ].join('; ');
}

export const config = { matcher: ['/((?!_next/|api/|favicon.ico|.*\\.(?:svg|png|woff2)$).*)'] };
