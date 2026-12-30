import { createRoute, z } from '@hono/zod-openapi';
import {
  agreementRequest,
  createDealRequest,
  deal,
  dealChanged,
  dealPage,
  dealQuery,
  DEALS_PAGE_SIZE,
  endDealRequest,
  leadDeals,
  moveDealRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { retryKey } from '../properties/routes';

const params = z.object({ id: z.uuid() });
const changed = responses(dealChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, dealChanged, await runAsUser<{ id: string }>(c, fn, args));

const endRoute = (path: string, summary: string) =>
  createRoute({
    method: 'post',
    path,
    summary,
    request: { params, ...jsonBody(endDealRequest) },
    responses: changed,
  });
const cancelRoute = endRoute('/deals/{id}/cancel', 'Cancel a deal and free its parts');
const notCompletedRoute = endRoute(
  '/deals/{id}/not-completed',
  'Record that the deal fell through, and free its parts',
);

export const dealRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/leads/{id}/deals',
      summary: 'The agreements and deals of one request',
      request: { params },
      responses: responses(leadDeals, 'For staff only'),
    }),
    async (c) =>
      reply(
        c,
        leadDeals,
        await runAsUser<z.input<typeof leadDeals>>(c, 'lead_deals', {
          p_lead: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/documented-agreements',
      summary: 'Write down what both sides agreed, with its document or message (BR-22)',
      request: { params, ...jsonBody(agreementRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'record_agreement', {
        p_lead: c.req.valid('param').id,
        p_data: c.req.valid('json'),
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/deals',
      summary: 'Open a deal from an agreement and lock its parts (BR-28)',
      request: { headers: retryKey, ...jsonBody(createDealRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'create_deal', {
        p_agreement: c.req.valid('json').agreementId,
        p_key: c.req.valid('header')['idempotency-key'],
      }),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/deals',
      summary: 'Deals that the caller may see',
      request: { query: dealQuery },
      responses: responses(dealPage, 'One page'),
    }),
    async (c) => {
      const { state, mine, page } = c.req.valid('query');
      return reply(
        c,
        dealPage,
        await runAsUser<z.input<typeof dealPage>>(c, 'list_deals', {
          p_open: state === 'open',
          p_mine: mine === '1',
          p_page: page,
          p_size: DEALS_PAGE_SIZE,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/deals/{id}',
      summary: 'One deal with its agreement, parties, locked parts and history',
      request: { params },
      responses: responses(deal, 'The deal'),
    }),
    async (c) =>
      reply(
        c,
        deal,
        await runAsUser<z.input<typeof deal>>(c, 'read_deal', {
          p_deal: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/deals/{id}/move-to-documentation',
      summary: 'From a preliminary agreement to documentation (BR-23)',
      request: { params, ...jsonBody(moveDealRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'move_deal_to_documentation', {
        p_deal: c.req.valid('param').id,
        p_version: c.req.valid('json').version,
      }),
  )
  .openapi(cancelRoute, (c) =>
    run(c, 'end_deal', {
      p_deal: c.req.valid('param').id,
      p_version: c.req.valid('json').version,
      p_outcome: 'cancelled',
      p_reason: c.req.valid('json').reason,
    }),
  )
  .openapi(notCompletedRoute, (c) =>
    run(c, 'end_deal', {
      p_deal: c.req.valid('param').id,
      p_version: c.req.valid('json').version,
      p_outcome: 'not_completed',
      p_reason: c.req.valid('json').reason,
    }),
  );
