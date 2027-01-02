import { createRoute, z } from '@hono/zod-openapi';
import {
  activityRequest,
  assignees,
  assignRequest,
  claimDecisionRequest,
  closeRequest,
  completeAckRequest,
  disclosureResponse,
  generalRequest,
  handedOver,
  handOverRequest,
  lead,
  leadChanged,
  leadPage,
  leadQuery,
  LEADS_PAGE_SIZE,
  manualLead,
  publicTerms,
  qualifyRequest,
  submitted,
  viewingRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { hmacHex } from '../../lib/crypto';
import { humanOnly } from '../../middleware/human';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { expectOk, type Outcome, runAsUser } from '../../lib/outcome';
import { deviceId, requireSession } from '../../lib/session-cookies';

const params = z.object({ id: z.uuid() });
const changed = responses(leadChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, leadChanged, await runAsUser<{ id: string }>(c, fn, args));

/** Public forms go in through the server, which says where they came from without saying who. */
export async function send(c: Context<AppContext>, fn: string, data: Record<string, unknown>) {
  const { env } = c.var.services;
  const device = deviceId(c);
  const hash = (value: string) => hmacHex(env.OTP_HMAC_KEY, value);
  expectOk(
    await c.var.db.asService<Outcome<object>>(fn, {
      p_data: {
        ...data,
        deviceHash: await hash(`device:${device}`),
        ipHash: await hash(`ip:${c.var.clientIp ?? 'unknown'}`),
      },
    }),
  );
  return reply(c, submitted, { received: true });
}

export const requestRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/public/terms',
      summary: 'What a deal costs, for the public pages',
      responses: responses(publicTerms, 'Null before a policy is issued'),
    }),
    async (c) => {
      const terms = await c.var.db.asVisitor<z.input<typeof publicTerms>['terms']>(
        'public_terms',
        {},
      );
      return reply(c, publicTerms, { terms });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/public/listings/{slug}/disclosure',
      summary: 'The commission as a visitor must see it before agreeing (BR-47)',
      request: { params: z.object({ slug: z.string().max(40) }) },
      responses: responses(disclosureResponse, 'Null while a viewing cannot be asked for'),
    }),
    async (c) => {
      const found = await c.var.db.asVisitor<z.input<typeof disclosureResponse>['disclosure']>(
        'listing_disclosure',
        { p_slug: c.req.valid('param').slug },
      );
      return reply(c, disclosureResponse, { disclosure: found });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/public/listings/{slug}/viewing-requests',
      middleware: [humanOnly] as const,
      summary: 'Ask to see a property',
      request: {
        params: z.object({ slug: z.string().max(40) }),
        ...jsonBody(viewingRequest),
      },
      responses: responses(submitted, 'Received. The same for a known and an unknown number'),
    }),
    (c) => send(c, 'submit_viewing_request', { ...c.req.valid('json'), ...c.req.valid('param') }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/public/requests',
      middleware: [humanOnly] as const,
      summary: 'Say what you are looking for',
      request: { ...jsonBody(generalRequest) },
      responses: responses(submitted, 'Received'),
    }),
    (c) => send(c, 'submit_request', c.req.valid('json')),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/leads',
      summary: 'The inbox: every request the caller may see',
      request: { query: leadQuery },
      responses: responses(leadPage, 'One page, newest first'),
    }),
    async (c) => {
      const { state, mine, page } = c.req.valid('query');
      return reply(
        c,
        leadPage,
        await runAsUser<z.input<typeof leadPage>>(c, 'list_leads', {
          p_open: state === 'open',
          p_mine: mine === '1',
          p_page: page,
          p_size: LEADS_PAGE_SIZE,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads',
      summary: 'A request that came by phone or in person',
      request: { ...jsonBody(manualLead) },
      responses: changed,
    }),
    (c) => run(c, 'create_lead', { p_data: c.req.valid('json') }),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/lead-assignees',
      summary: 'Who can be given a request',
      responses: responses(assignees, 'People'),
    }),
    async (c) => {
      const { accessToken } = requireSession(c);
      const people = await c.var.db.asUser<z.input<typeof assignees>['people']>(
        accessToken,
        'lead_assignees',
      );
      return reply(c, assignees, { people });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/leads/{id}',
      summary: 'One request with its acknowledgment, protection and history',
      request: { params },
      responses: responses(lead, 'The request'),
    }),
    async (c) =>
      reply(
        c,
        lead,
        await runAsUser<z.input<typeof lead>>(c, 'read_lead', {
          p_lead: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/activities',
      summary: 'Write down a call, a message, a visit or a note',
      request: { params, ...jsonBody(activityRequest) },
      responses: changed,
    }),
    (c) => {
      const { kind, body, followUp } = c.req.valid('json');
      return run(c, 'log_lead_activity', {
        p_lead: c.req.valid('param').id,
        p_kind: kind,
        p_body: body,
        p_follow_up: followUp,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/qualify',
      summary: 'Mark a contacted request as qualified',
      request: { params, ...jsonBody(qualifyRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, note } = c.req.valid('json');
      return run(c, 'qualify_lead', {
        p_lead: c.req.valid('param').id,
        p_version: version,
        p_note: note,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/close',
      summary: 'Close a request that was lost',
      request: { params, ...jsonBody(closeRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, reason, note } = c.req.valid('json');
      return run(c, 'close_lead', {
        p_lead: c.req.valid('param').id,
        p_version: version,
        p_reason: reason,
        p_note: note,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/assign',
      summary: 'Give it to someone',
      request: { params, ...jsonBody(assignRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'assign_lead', {
        p_lead: c.req.valid('param').id,
        p_staff: c.req.valid('json').staffId,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/acknowledgment/send',
      summary: 'Send the disclosure again',
      request: { params },
      responses: changed,
    }),
    (c) => run(c, 'send_acknowledgment', { p_lead: c.req.valid('param').id }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/acknowledgment/complete',
      summary: 'Complete it, saying what proves it (BR-16, BR-50)',
      request: { params, ...jsonBody(completeAckRequest) },
      responses: changed,
    }),
    (c) => {
      const { method, note } = c.req.valid('json');
      return run(c, 'complete_acknowledgment', {
        p_lead: c.req.valid('param').id,
        p_method: method,
        p_note: note,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/prior-knowledge',
      summary: 'Accept or refuse the claim of prior knowledge (BR-51)',
      request: { params, ...jsonBody(claimDecisionRequest) },
      responses: changed,
    }),
    (c) => {
      const { accept, reason } = c.req.valid('json');
      return run(c, 'decide_prior_knowledge', {
        p_lead: c.req.valid('param').id,
        p_accept: accept,
        p_reason: reason,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff/{id}/hand-over',
      summary: 'Move the open requests of a person to another (BR-62)',
      request: { params, ...jsonBody(handOverRequest) },
      responses: responses(handedOver, 'How many moved'),
    }),
    async (c) =>
      reply(
        c,
        handedOver,
        await runAsUser<z.input<typeof handedOver>>(c, 'hand_over_work', {
          p_staff: c.req.valid('param').id,
          p_to: c.req.valid('json').to,
        }),
      ),
  );
