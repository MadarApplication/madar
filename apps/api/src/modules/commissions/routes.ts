import { createRoute, z } from '@hono/zod-openapi';
import {
  approveLineRequest,
  commissionPage,
  commissionQuery,
  dealChanged,
  moneyBackDecision,
  receiptRequest,
  reversalRequest,
  settlementRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { retryKey } from '../properties/routes';

const params = z.object({ id: z.uuid() });
const changed = responses(dealChanged, 'Done. The id is that of the deal');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, dealChanged, await runAsUser<{ id: string }>(c, fn, args));

export const commissionRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/commission-lines',
      summary: 'Commission lines by what they wait for',
      request: { query: commissionQuery },
      responses: responses(commissionPage, 'One page'),
    }),
    async (c) => {
      const { tab, page } = c.req.valid('query');
      return reply(
        c,
        commissionPage,
        await runAsUser<z.input<typeof commissionPage>>(c, 'list_commissions', {
          p_tab: tab,
          p_page: page,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/commission-lines/{id}/approve',
      summary: 'Approve a line, by someone who took no part in the deal (BR-40, BR-52)',
      request: { params, headers: retryKey, ...jsonBody(approveLineRequest) },
      responses: changed,
    }),
    (c) => {
      const body = c.req.valid('json');
      return run(c, 'approve_line', {
        p_line: c.req.valid('param').id,
        p_version: body.version,
        p_contract: body.contractVersionId,
        p_session: body.sessionConfirmed,
        p_clause: body.clauseConfirmed,
        p_key: c.req.valid('header')['idempotency-key'],
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/commission-lines/{id}/receipts',
      summary: 'Record money received, with its proof and invoice number (BR-54, BR-55)',
      request: { params, headers: retryKey, ...jsonBody(receiptRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'record_receipt', {
        p_line: c.req.valid('param').id,
        p_data: c.req.valid('json'),
        p_key: c.req.valid('header')['idempotency-key'],
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/receipts/{id}/reversals',
      summary: 'Ask to reverse a receipt. Nothing moves until a second person agrees (BR-56)',
      request: { params, ...jsonBody(reversalRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'request_reversal', {
        p_receipt: c.req.valid('param').id,
        p_reason: c.req.valid('json').reason,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/money-back-requests/{id}/decision',
      summary: 'Agree to a reversal or a refund, or refuse a reversal (BR-56, D-03)',
      request: { params, headers: retryKey, ...jsonBody(moneyBackDecision) },
      responses: changed,
    }),
    (c) =>
      run(c, 'decide_money_back', {
        p_request: c.req.valid('param').id,
        p_approve: c.req.valid('json').approve,
        p_key: c.req.valid('header')['idempotency-key'],
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/commission-lines/{id}/settlement',
      summary: 'Decide what happens to a line with money on it whose amount changed (D-03)',
      request: { params, headers: retryKey, ...jsonBody(settlementRequest) },
      responses: changed,
    }),
    (c) => {
      const body = c.req.valid('json');
      return run(c, 'settle_line', {
        p_line: c.req.valid('param').id,
        p_version: body.version,
        p_decision: body.decision,
        p_reason: body.reason,
        p_key: c.req.valid('header')['idempotency-key'],
      });
    },
  );
