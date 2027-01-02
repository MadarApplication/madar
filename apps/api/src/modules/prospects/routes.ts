import { createRoute, z } from '@hono/zod-openapi';
import {
  draftFromProspectRequest,
  prospectChanged,
  prospectOutcomeRequest,
  prospectPage,
  prospectQuery,
  PROSPECTS_PAGE_SIZE,
  referralRequest,
  submitted,
  threadAdded,
  threadRequest,
} from '@madar/contracts';
import { humanOnly } from '../../middleware/human';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { columns, retryKey } from '../properties/routes';
import { send } from '../requests/routes';

const params = z.object({ id: z.uuid() });

export const prospectRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'post',
      path: '/public/referrals',
      middleware: [humanOnly] as const,
      summary: 'Name an owner who has a property (BR-33, BR-64)',
      request: { ...jsonBody(referralRequest) },
      responses: responses(submitted, 'Received, whether or not the number was known'),
    }),
    (c) => send(c, 'submit_referral', c.req.valid('json')),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/prospects',
      summary: 'Referrals, or adverts found elsewhere (BR-75)',
      request: { query: prospectQuery },
      responses: responses(prospectPage, 'One page, newest first'),
    }),
    async (c) => {
      const { kind, state, page, id } = c.req.valid('query');
      return reply(
        c,
        prospectPage,
        await runAsUser<z.input<typeof prospectPage>>(c, 'list_prospects', {
          p_kind: kind,
          p_open: state === 'open',
          p_page: page,
          p_size: PROSPECTS_PAGE_SIZE,
          p_id: id ?? null,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/prospects/{id}/outcome',
      summary: 'What the owner said. A refusal erases their details (BR-65)',
      request: { params, ...jsonBody(prospectOutcomeRequest) },
      responses: responses(prospectChanged, 'Done'),
    }),
    async (c) => {
      const { version, outcome } = c.req.valid('json');
      return reply(
        c,
        prospectChanged,
        await runAsUser<{ id: string }>(c, 'decide_prospect', {
          p_prospect: c.req.valid('param').id,
          p_version: version,
          p_outcome: outcome,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/threads',
      summary: 'Keep an advert found elsewhere, to reach its owner (BR-75)',
      request: { headers: retryKey, ...jsonBody(threadRequest) },
      responses: responses(threadAdded, 'Kept'),
    }),
    async (c) =>
      reply(
        c,
        threadAdded,
        await runAsUser<z.input<typeof threadAdded>>(c, 'add_thread', {
          p_key: c.req.valid('header')['idempotency-key'],
          p_data: c.req.valid('json'),
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/prospects/{id}/property',
      summary: 'Add the draft property of an owner who agreed',
      request: { params, headers: retryKey, ...jsonBody(draftFromProspectRequest) },
      responses: responses(prospectChanged, 'The property'),
    }),
    async (c) => {
      const { measures, ...data } = c.req.valid('json');
      return reply(
        c,
        prospectChanged,
        await runAsUser<{ id: string }>(c, 'draft_from_prospect', {
          p_prospect: c.req.valid('param').id,
          p_key: c.req.valid('header')['idempotency-key'],
          p_data: { ...data, measures: columns(measures) },
        }),
      );
    },
  );
