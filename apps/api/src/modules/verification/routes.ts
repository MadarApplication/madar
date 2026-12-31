import { createRoute, z } from '@hono/zod-openapi';
import {
  companyRequest,
  myAccount,
  roleRequest,
  verificationDecision,
  verificationPage,
  verificationQuery,
  verificationView,
} from '@madar/contracts';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

const params = z.object({ id: z.uuid() });
const done = z.object({ done: z.literal(true) });

export const verificationRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/me/account',
      summary: "A customer's own roles and companies, with what was decided",
      responses: responses(myAccount, 'The account'),
    }),
    async (c) => reply(c, myAccount, await runAsUser<z.input<typeof myAccount>>(c, 'my_account')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/roles',
      summary: 'Ask for a role that needs a paper (BR-04)',
      request: jsonBody(roleRequest),
      responses: responses(done, 'Waiting for review'),
    }),
    async (c) => {
      const { role, name, registrationNo } = c.req.valid('json');
      await runAsUser(c, 'request_role', {
        p_role: role,
        p_name: name,
        p_registration_no: registrationNo ?? null,
      });
      return reply(c, done, { done: true });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/me/companies',
      summary: 'Link yourself to a company, by a capacity (BR-01)',
      request: jsonBody(companyRequest),
      responses: responses(done, 'Waiting for review'),
    }),
    async (c) => {
      const { name, registerNo, taxCardNo, capacity } = c.req.valid('json');
      await runAsUser(c, 'request_company', {
        p_name: name,
        p_register_no: registerNo,
        p_tax_card_no: taxCardNo,
        p_capacity: capacity,
      });
      return reply(c, done, { done: true });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/role-verifications',
      summary: 'Requests waiting for review, or already decided',
      request: { query: verificationQuery },
      responses: responses(verificationPage, 'One page'),
    }),
    async (c) => {
      const { state, page } = c.req.valid('query');
      const found = await runAsUser<z.input<typeof verificationPage>>(c, 'list_verifications', {
        p_state: state,
        p_page: page,
      });
      return reply(c, verificationPage, found);
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/role-verifications/{id}',
      summary: 'One request with its papers. Recorded.',
      request: { params },
      responses: responses(verificationView, 'The request'),
    }),
    async (c) => {
      const found = await runAsUser<z.input<typeof verificationView>>(c, 'get_verification', {
        p_request: c.req.valid('param').id,
      });
      return reply(c, verificationView, found);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/role-verifications/{id}/decide',
      summary: 'Approve or reject. Approval needs every required paper to have passed its scan.',
      request: { params, ...jsonBody(verificationDecision) },
      responses: responses(done, 'Decided'),
    }),
    async (c) => {
      const { verdict, reason, expiresOn, documentIds } = c.req.valid('json');
      await runAsUser(c, 'decide_verification', {
        p_request: c.req.valid('param').id,
        p_verdict: verdict,
        p_reason: reason ?? null,
        p_expires_on: expiresOn ?? null,
        p_document_ids: documentIds,
      });
      return reply(c, done, { done: true });
    },
  );
