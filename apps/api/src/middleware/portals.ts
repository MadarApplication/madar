import { createMiddleware } from 'hono/factory';
import type { AppContext } from '../context';
import { ApiError } from '../lib/api-error';

/** A portal route that is switched off does not exist. `site` keeps it to one of the two sites. */
export const portals = (site: 'public' | 'staff') =>
  createMiddleware<AppContext>(async (c, next) => {
    if (c.var.services.env.PORTALS !== 'on' || c.var.surface !== site) {
      throw new ApiError('NOT_FOUND');
    }
    await next();
  });
