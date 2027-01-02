import { createRoute, z } from '@hono/zod-openapi';
import {
  ownerFeedbackRequest,
  ownerPortal,
  ownerReleaseRequest,
  ownerTimesRequest,
  viewingChanged,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { portals } from '../../middleware/portals';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { cairoTimes } from './times';

const params = z.object({ id: z.uuid() });
const changed = responses(viewingChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, viewingChanged, await runAsUser<{ id: string }>(c, fn, args));

/** The owner portal (R2), and the one staff command that feeds it. */
export const ownerPortalRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/owner/portal',
      middleware: [portals('public')] as const,
      summary: "An owner's properties, requests without identity, protections and agreements",
      responses: responses(ownerPortal, 'What is theirs'),
    }),
    async (c) =>
      reply(c, ownerPortal, await runAsUser<z.input<typeof ownerPortal>>(c, 'owner_portal')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/leads/{id}/times',
      middleware: [portals('public')] as const,
      summary: 'Send the times the owner can do',
      request: { params, ...jsonBody(ownerTimesRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'owner_send_times', {
        p_lead: c.req.valid('param').id,
        p_times: cairoTimes(c.req.valid('json').times),
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/viewings/{id}/feedback',
      middleware: [portals('public')] as const,
      summary: 'Say how it went. It is information for Madar, and makes no deal (BR-22)',
      request: { params, ...jsonBody(ownerFeedbackRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'owner_feedback', {
        p_viewing: c.req.valid('param').id,
        p_answer: c.req.valid('json').answer,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/owner-release',
      middleware: [portals('staff')] as const,
      summary: 'Write what the owner is told about a request',
      request: { params, ...jsonBody(ownerReleaseRequest) },
      responses: changed,
    }),
    (c) => {
      const { clientType, activity } = c.req.valid('json');
      return run(c, 'release_to_owner', {
        p_lead: c.req.valid('param').id,
        p_client_type: clientType,
        p_activity: activity,
      });
    },
  );
