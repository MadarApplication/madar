import { createRoute, z } from '@hono/zod-openapi';
import {
  completionReportRequest,
  decideObjectionRequest,
  disputeChanged,
  disputeReasonRequest,
  disputes,
  objectionRequest,
  openClaimRequest,
  ownerDisputes,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { portals } from '../../middleware/portals';

const params = z.object({ id: z.uuid() });
const changed = responses(disputeChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, disputeChanged, await runAsUser<{ id: string }>(c, fn, args));

/** Objections, outside completion reports and claims (BR-19, BR-63). */
export const claimRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/owner/disputes',
      middleware: [portals('public')] as const,
      summary: "An owner's objections and reports, and any identity revealed to them",
      responses: responses(ownerDisputes, 'What is theirs'),
    }),
    async (c) =>
      reply(c, ownerDisputes, await runAsUser<z.input<typeof ownerDisputes>>(c, 'owner_disputes')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/protections/{ref}/objection',
      middleware: [portals('public')] as const,
      summary: 'Object to a protection, by the request number the owner was shown',
      request: {
        params: z.object({ ref: z.string().min(1).max(40) }),
        ...jsonBody(objectionRequest),
      },
      responses: changed,
    }),
    (c) =>
      run(c, 'owner_object', {
        p_ref: c.req.valid('param').ref,
        p_reason: c.req.valid('json').reason,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/properties/{id}/completion-report',
      middleware: [portals('public')] as const,
      summary: 'Report that the property was sold or let outside Madar. It opens no claim',
      request: { params, ...jsonBody(completionReportRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'owner_report_completion', {
        p_property: c.req.valid('param').id,
        p_details: c.req.valid('json').details,
      }),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/disputes',
      middleware: [portals('staff')] as const,
      summary: 'Objections, waiting reports and claims',
      responses: responses(disputes, 'All three'),
    }),
    async (c) => reply(c, disputes, await runAsUser<z.input<typeof disputes>>(c, 'list_disputes')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/objections/{id}/decide',
      middleware: [portals('staff')] as const,
      summary: 'Keep the protection or remove it, with a reason',
      request: { params, ...jsonBody(decideObjectionRequest) },
      responses: changed,
    }),
    (c) => {
      const { remove, reason } = c.req.valid('json');
      return run(c, 'decide_objection', {
        p_objection: c.req.valid('param').id,
        p_remove: remove,
        p_reason: reason,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/completion-reports/{id}/close',
      middleware: [portals('staff')] as const,
      summary: 'Close a report that nothing is claimed from',
      request: { params, ...jsonBody(disputeReasonRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'close_completion_report', {
        p_report: c.req.valid('param').id,
        p_reason: c.req.valid('json').reason,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/claims',
      middleware: [portals('staff')] as const,
      summary: 'Open a claim by hand on a protected request',
      request: jsonBody(openClaimRequest),
      responses: changed,
    }),
    (c) => {
      const { requestNo, reportId, reason } = c.req.valid('json');
      return run(c, 'open_claim', {
        p_request_no: requestNo,
        p_report: reportId,
        p_reason: reason,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/claims/{id}/withdraw',
      middleware: [portals('staff')] as const,
      summary: 'Withdraw a claim opened in error. Not by who opened it',
      request: { params, ...jsonBody(disputeReasonRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'withdraw_claim', {
        p_claim: c.req.valid('param').id,
        p_reason: c.req.valid('json').reason,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/claims/{id}/reveal-identity',
      middleware: [portals('staff')] as const,
      summary: 'Let the owner see who the claimed client is (BR-63)',
      request: { params },
      responses: changed,
    }),
    (c) => run(c, 'reveal_identity', { p_claim: c.req.valid('param').id }),
  );
