import { createRoute, z } from '@hono/zod-openapi';
import {
  myData,
  myPrivacy,
  privacyDecision,
  privacyPage,
  privacyQuery,
  privacyView,
} from '@madar/contracts';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

const params = z.object({ id: z.uuid() });
const done = z.object({ done: z.literal(true) });

export const privacyRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/me/privacy',
      summary: "Where a customer's own erasure request stands",
      responses: responses(myPrivacy, 'The latest request'),
    }),
    async (c) => reply(c, myPrivacy, await runAsUser<z.input<typeof myPrivacy>>(c, 'my_privacy')),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/me/data',
      summary: "A customer's own copy of what is held about them",
      responses: responses(myData, 'The copy'),
    }),
    async (c) => {
      const { data } = await runAsUser<{ data: z.input<typeof myData> }>(c, 'export_my_data');
      return reply(c, myData, data);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/erasure-request',
      summary: 'Ask for your data to be anonymised',
      responses: responses(done, 'Waiting for a decision'),
    }),
    async (c) => {
      await runAsUser(c, 'request_erasure');
      return reply(c, done, { done: true });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/privacy-requests',
      summary: 'Erasure requests, open or decided',
      request: { query: privacyQuery },
      responses: responses(privacyPage, 'Requests'),
    }),
    async (c) => {
      const { state, page } = c.req.valid('query');
      return reply(
        c,
        privacyPage,
        await runAsUser<z.input<typeof privacyPage>>(c, 'list_privacy_requests', {
          p_state: state,
          p_page: page,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/privacy-requests/{id}',
      summary: 'One request, with what would be anonymised, what stays and what stands in the way',
      request: { params },
      responses: responses(privacyView, 'The request'),
    }),
    async (c) =>
      reply(
        c,
        privacyView,
        await runAsUser<z.input<typeof privacyView>>(c, 'get_privacy_request', {
          p_request: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/privacy-requests/{id}/decide',
      summary: 'Anonymise the person, or refuse with a reason',
      request: { params, ...jsonBody(privacyDecision) },
      responses: responses(done, 'Decided'),
    }),
    async (c) => {
      const { verdict, reason } = c.req.valid('json');
      const { loginId } = await runAsUser<{ loginId: string | null }>(c, 'decide_privacy_request', {
        p_request: c.req.valid('param').id,
        p_verdict: verdict,
        p_reason: reason ?? null,
      });
      // The account is already closed and the login holds no personal data, so a failure to
      // remove it is logged and does not undo the decision.
      if (loginId) {
        await c.var.auth.removeLogin(loginId).catch((error: unknown) => {
          const { requestId, services } = c.var;
          services.log('error', 'privacy.login_not_removed', { requestId, error });
        });
      }
      return reply(c, done, { done: true });
    },
  );
