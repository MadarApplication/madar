import { createRoute, z } from '@hono/zod-openapi';
import {
  chooseTimeRequest,
  clientCancelRequest,
  clientPortal,
  viewingChanged,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { portals } from '../../middleware/portals';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

const params = z.object({ id: z.uuid() });
const changed = responses(viewingChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, viewingChanged, await runAsUser<{ id: string }>(c, fn, args));

/** The client portal (R2). The database takes the person from the session, never from the request. */
export const clientPortalRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/client/portal',
      middleware: [portals('public')] as const,
      summary: "A client's own requests and viewings",
      responses: responses(clientPortal, 'Newest first'),
    }),
    async (c) =>
      reply(c, clientPortal, await runAsUser<z.input<typeof clientPortal>>(c, 'client_portal')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/client/proposals/{id}/choose',
      middleware: [portals('public')] as const,
      summary: 'Pick one of the proposed times',
      request: { params, ...jsonBody(chooseTimeRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'choose_viewing_time', {
        p_proposal: c.req.valid('param').id,
        p_starts_at: c.req.valid('json').startsAt,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/client/viewings/{id}/cancel',
      middleware: [portals('public')] as const,
      summary: 'Cancel your own viewing before its time',
      request: { params, ...jsonBody(clientCancelRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'client_cancel_viewing', {
        p_viewing: c.req.valid('param').id,
        p_version: c.req.valid('json').version,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/client/requests/{id}/ask-time',
      middleware: [portals('public')] as const,
      summary: 'Ask for a viewing time',
      request: { params },
      responses: changed,
    }),
    (c) => run(c, 'client_ask_viewing_time', { p_lead: c.req.valid('param').id }),
  );
