import type { AppContext, Services } from './context';
import { ApiError } from './lib/api-error';
import { createRouter } from './lib/openapi';
import { jsonLimit, requestContext, sameOrigin, surface } from './middleware/request';
import { auditRoutes } from './modules/audit/routes';
import { documentRoutes } from './modules/documents/routes';
import { identityRoutes } from './modules/identity/routes';
import { consentRoutes } from './modules/consent/routes';
import { commissionRoutes } from './modules/commissions/routes';
import { dealRoutes } from './modules/deals/routes';
import { listingRoutes } from './modules/listings/routes';
import { prospectRoutes } from './modules/prospects/routes';
import { reportRoutes } from './modules/reports/routes';
import { requestRoutes } from './modules/requests/routes';
import { claimRoutes } from './modules/claims/routes';
import { siteAccessRoutes } from './modules/site-access/routes';
import { ownerPortalRoutes } from './modules/viewings/owner';
import { clientPortalRoutes } from './modules/viewings/portal';
import { viewingRoutes } from './modules/viewings/routes';
import { webhookRoutes } from './modules/messages/webhooks';
import { notificationRoutes } from './modules/notifications/routes';
import { ownerPropertyRoutes } from './modules/properties/owner';
import { brokerRoutes } from './modules/broker/routes';
import { propertyRoutes } from './modules/properties/routes';
import { referenceRoutes } from './modules/reference/routes';
import { staffRoutes } from './modules/staff/routes';
import { privacyRoutes } from './modules/privacy/routes';
import { verificationRoutes } from './modules/verification/routes';
import { HTTPException } from 'hono/http-exception';
import type { Context } from 'hono';

export function createApp(services: Services) {
  const app = createRouter().basePath('/api/v1');

  const fail = (c: Context<AppContext>, error: ApiError) =>
    c.json(error.toBody(c.var.requestId), error.status);

  app.onError((error, c) => {
    if (error instanceof ApiError) return fail(c, error);
    if (error instanceof HTTPException && error.status < 500)
      return fail(c, new ApiError('BAD_REQUEST'));
    services.log('error', 'request.failed', {
      requestId: c.var.requestId,
      path: c.req.path,
      error,
      cause: error.cause instanceof Error ? error.cause : undefined,
    });
    return fail(c, new ApiError('INTERNAL'));
  });
  app.notFound((c) => fail(c, new ApiError('NOT_FOUND')));

  app.use(requestContext(services));
  // Before the hostname check, because monitors call the Worker directly.
  app.get('/health', (c) =>
    c.json({ data: { status: 'ok' }, meta: { requestId: c.var.requestId } }),
  );
  // Also before it: providers are no browsers. Each request proves itself with a signature.
  app.route('/', webhookRoutes);
  app.use(surface, sameOrigin, jsonLimit);
  app.route('/', identityRoutes);
  app.route('/', referenceRoutes);
  app.route('/', staffRoutes);
  app.route('/', documentRoutes);
  app.route('/', auditRoutes);
  app.route('/', propertyRoutes);
  app.route('/', notificationRoutes);
  app.route('/', listingRoutes);
  app.route('/', consentRoutes);
  app.route('/', dealRoutes);
  app.route('/', commissionRoutes);
  app.route('/', reportRoutes);
  app.route('/', requestRoutes);
  app.route('/', viewingRoutes);
  app.route('/', clientPortalRoutes);
  app.route('/', ownerPortalRoutes);
  app.route('/', ownerPropertyRoutes);
  app.route('/', brokerRoutes);
  app.route('/', claimRoutes);
  app.route('/', siteAccessRoutes);
  app.route('/', prospectRoutes);
  app.route('/', verificationRoutes);
  app.route('/', privacyRoutes);

  if (services.env.APP_ENV === 'development') {
    app.doc31('/openapi.json', { openapi: '3.1.0', info: { title: 'Madar API', version: '1' } });
  }
  return app;
}
