import { createRoute, z } from '@hono/zod-openapi';
import {
  ownerSiteAccess,
  siteAccessChanged,
  siteAccessRequest,
  siteAccessStateRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { portals } from '../../middleware/portals';

const params = z.object({ id: z.uuid() });
const changed = responses(siteAccessChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, siteAccessChanged, await runAsUser<{ id: string }>(c, fn, args));

/** The owner's permission to enter for viewings (BR-31). */
export const siteAccessRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/owner/site-access',
      middleware: [portals('public')] as const,
      summary: "An owner's permissions and how each was used",
      responses: responses(ownerSiteAccess, 'One entry for each property'),
    }),
    async (c) =>
      reply(
        c,
        ownerSiteAccess,
        await runAsUser<z.input<typeof ownerSiteAccess>>(c, 'owner_site_access'),
      ),
  )
  .openapi(
    createRoute({
      method: 'put',
      path: '/owner/properties/{id}/site-access',
      middleware: [portals('public')] as const,
      summary: 'Who opens the property for viewings, on which days, hours and until when',
      request: { params, ...jsonBody(siteAccessRequest) },
      responses: changed,
    }),
    (c) => {
      const body = c.req.valid('json');
      return run(c, 'owner_set_site_access', {
        p_property: c.req.valid('param').id,
        p_name: body.personName,
        p_phone: body.personPhone,
        // In the text form that PostgreSQL reads.
        p_days: `{${body.days.join(',')}}`,
        p_from: body.from,
        p_to: body.to,
        p_expires: body.expiresOn,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/properties/{id}/site-access/state',
      middleware: [portals('public')] as const,
      summary: 'Stop the permission at once, or resume it',
      request: { params, ...jsonBody(siteAccessStateRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'owner_stop_site_access', {
        p_property: c.req.valid('param').id,
        p_stopped: c.req.valid('json').stopped,
      }),
  );
