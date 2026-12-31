import { createRoute, z } from '@hono/zod-openapi';
import {
  adSpendRequest,
  costReversalRequest,
  dealChanged,
  dealCostRequest,
  dealEconomics,
  home,
  incentiveData,
  incentiveQuery,
  protectionPage,
  protectionQuery,
  salesQuery,
  salesReport,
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

export const reportRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/home',
      summary: 'What waits for this person, by their roles',
      responses: responses(home, 'The blocks of their home screen'),
    }),
    async (c) => reply(c, home, await runAsUser<z.input<typeof home>>(c, 'home')),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/protections',
      summary: 'Protections, those with a claim to decide first (BR-51)',
      request: { query: protectionQuery },
      responses: responses(protectionPage, 'One page'),
    }),
    async (c) =>
      reply(
        c,
        protectionPage,
        await runAsUser<z.input<typeof protectionPage>>(c, 'list_protections', {
          p_page: c.req.valid('query').page,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/deals/{id}/economics',
      summary: 'What one deal brings and what it cost (specification 1.3)',
      request: { params },
      responses: responses(dealEconomics, 'Figures of the deal'),
    }),
    async (c) =>
      reply(
        c,
        dealEconomics,
        await runAsUser<z.input<typeof dealEconomics>>(c, 'deal_economics', {
          p_deal: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/deals/{id}/costs',
      summary: 'Enter a direct cost of a deal',
      request: { params, headers: retryKey, ...jsonBody(dealCostRequest) },
      responses: changed,
    }),
    (c) => {
      const body = c.req.valid('json');
      return run(c, 'add_deal_cost', {
        p_deal: c.req.valid('param').id,
        p_kind: body.kind,
        p_amount: body.amount,
        p_note: body.note,
        p_key: c.req.valid('header')['idempotency-key'],
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/deal-costs/{id}/reversals',
      summary: 'Correct a cost by a reversing row, with its reason',
      request: { params, ...jsonBody(costReversalRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'reverse_deal_cost', {
        p_cost: c.req.valid('param').id,
        p_reason: c.req.valid('json').reason,
      }),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/reports/sales',
      summary: 'The sales dashboard, between two days of Cairo',
      request: { query: salesQuery },
      responses: responses(salesReport, 'The figures'),
    }),
    async (c) => {
      const { from, to } = c.req.valid('query');
      return reply(
        c,
        salesReport,
        await runAsUser<z.input<typeof salesReport>>(c, 'sales_report', { p_from: from, p_to: to }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'put',
      path: '/reports/ad-spend',
      summary: 'What was spent on adverts in one month and area',
      request: jsonBody(adSpendRequest),
      responses: changed,
    }),
    (c) => {
      const body = c.req.valid('json');
      return run(c, 'set_ad_spend', {
        p_month: body.month,
        p_area: body.areaId,
        p_amount: body.amount,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/reports/incentive-data',
      summary: 'What finance needs to work out team incentives by hand (D-12)',
      request: { query: incentiveQuery },
      responses: responses(incentiveData, 'One month'),
    }),
    async (c) =>
      reply(
        c,
        incentiveData,
        await runAsUser<z.input<typeof incentiveData>>(c, 'incentive_data', {
          p_month: c.req.valid('query').month,
        }),
      ),
  );
