import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { AppContext, Services } from '../context';
import { ApiError } from '../lib/api-error';

export const requestContext = (services: Services) =>
  createMiddleware<AppContext>(async (c, next) => {
    const started = Date.now();
    const requestId = crypto.randomUUID();
    // Cloudflare sets this header itself and overwrites any value the visitor sends.
    const clientIp = c.req.header('cf-connecting-ip') ?? null;
    c.set('requestId', requestId);
    c.set('clientIp', clientIp);
    c.set('services', services);
    c.set('db', services.database({ requestId, clientIp }));
    c.set('auth', services.auth({ requestId, clientIp }));
    c.header('x-request-id', requestId);
    c.header('cache-control', 'no-store');
    await next();
    services.log('info', 'request', {
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Date.now() - started,
    });
  });

/** Decides which site was called, and rejects any other hostname. */
export const surface = createMiddleware<AppContext>(async (c, next) => {
  const { env } = c.var.services;
  const { origin } = new URL(c.req.url);
  if (origin === env.PUBLIC_BASE_URL) c.set('surface', 'public');
  else if (origin === env.STAFF_BASE_URL) c.set('surface', 'staff');
  else throw new ApiError('NOT_FOUND');
  await next();
});

/** Request forgery protection (T-18), on top of SameSite cookies. */
export const sameOrigin = createMiddleware<AppContext>(async (c, next) => {
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    const expected =
      c.var.surface === 'staff'
        ? c.var.services.env.STAFF_BASE_URL
        : c.var.services.env.PUBLIC_BASE_URL;
    if (c.req.header('origin') !== expected || c.req.header('x-madar-client') !== 'web') {
      throw new ApiError('ORIGIN_REJECTED');
    }
  }
  await next();
});

const smallBody = bodyLimit({
  maxSize: 128 * 1024,
  onError: () => {
    throw new ApiError('BAD_REQUEST');
  },
});
/** No form of ours comes near this. Files are sent as themselves and have their own limit. */
export const jsonLimit = createMiddleware<AppContext>((c, next) =>
  c.req.header('content-type')?.includes('json') ? smallBody(c, next) : next(),
);
