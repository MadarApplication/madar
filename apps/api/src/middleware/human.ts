import { createMiddleware } from 'hono/factory';
import type { AppContext } from '../context';
import { ApiError } from '../lib/api-error';

/**
 * The public forms take only what comes with a fresh Turnstile token (T-09, T-11, D-119). It runs
 * before the body is read, and the token travels in a header so that it is never stored. Staff
 * sign-in is left out, so that an outage of the check cannot lock the team out.
 */
export const humanOnly = createMiddleware<AppContext>(async (c, next) => {
  const { humanCheck, log } = c.var.services;
  if (humanCheck && c.var.surface === 'public') {
    const token = c.req.header('x-turnstile-token');
    const outcome = token ? await humanCheck.verify(token, c.var.clientIp) : 'failed';
    if (outcome === 'failed') throw new ApiError('HUMAN_CHECK_FAILED');
    // The limits in the database and the daily cost cap still apply.
    if (outcome === 'unavailable')
      log('warn', 'human_check.unavailable', { requestId: c.var.requestId });
  }
  await next();
});
