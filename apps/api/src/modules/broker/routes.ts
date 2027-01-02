import { createRoute, z } from '@hono/zod-openapi';
import {
  brokerAddPropertyRequest,
  brokerPortal,
  brokerPropertyAdded,
  myReferrals,
  ownerRepresentations,
  representationAnswer,
  representationAnswered,
  representationCode,
} from '@madar/contracts';
import { portals } from '../../middleware/portals';
import { ApiError } from '../../lib/api-error';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';
import { deviceId, requireSession } from '../../lib/session-cookies';
import { codeHmac, issueCode, readMe } from '../identity/service';
import { submissionData } from '../properties/owner';
import { retryKey } from '../properties/routes';

const params = z.object({ id: z.uuid() });
/** A code for one request's yes, and for nothing else (D-149). */
const bound = (id: string) => `representation:${id}`;

type Waiting = z.input<typeof ownerRepresentations>;

/** The broker portal, a referrer's referrals, and the owner's yes or no (R2, spec 2.3). */
export const brokerRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/broker/portal',
      middleware: [portals('public')] as const,
      summary: 'A registered broker’s units, the interest in them and their deals (BR-36)',
      responses: responses(brokerPortal, 'Theirs'),
    }),
    async (c) =>
      reply(c, brokerPortal, await runAsUser<z.input<typeof brokerPortal>>(c, 'broker_portal')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/broker/properties',
      middleware: [portals('public')] as const,
      summary: 'Add a property of an owner you represent. The owner is asked at once (BR-35).',
      request: { headers: retryKey, ...jsonBody(brokerAddPropertyRequest) },
      responses: responses(brokerPropertyAdded, 'Received'),
    }),
    async (c) => {
      const { ownerPhone, ownerInformed, ...form } = c.req.valid('json');
      return reply(
        c,
        brokerPropertyAdded,
        await runAsUser<{ id: string | null }>(c, 'broker_add_property', {
          p_key: c.req.valid('header')['idempotency-key'],
          p_data: { ...submissionData(form), ownerPhone, ownerInformed },
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/me/referrals',
      middleware: [portals('public')] as const,
      summary: 'The owners the person referred, and whether they are a registered broker',
      responses: responses(myReferrals, 'Theirs'),
    }),
    async (c) =>
      reply(c, myReferrals, await runAsUser<z.input<typeof myReferrals>>(c, 'my_referrals')),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/owner/representations',
      middleware: [portals('public')] as const,
      summary: 'Brokers waiting for the person’s word',
      responses: responses(ownerRepresentations, 'What waits'),
    }),
    async (c) =>
      reply(c, ownerRepresentations, await runAsUser<Waiting>(c, 'owner_representations')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/representations/{id}/code',
      middleware: [portals('public')] as const,
      summary: 'Send the code that a yes needs to the owner’s number (BR-35)',
      request: { params },
      responses: responses(representationCode, 'A code is on its way'),
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const { requests } = await runAsUser<Waiting>(c, 'owner_representations');
      if (!requests.some((r) => r.id === id)) throw new ApiError('NOT_FOUND');
      const { phone } = (await readMe(c.var, requireSession(c))) as unknown as { phone: string };
      return reply(
        c,
        representationCode,
        await issueCode(
          c.var,
          { purpose: 'representation', bound: bound(id), phone },
          deviceId(c),
          (work) => c.executionCtx.waitUntil(work),
        ),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/owner/representations/{id}/answer',
      middleware: [portals('public')] as const,
      summary: 'Agree to a broker with the code, or refuse (BR-35)',
      request: { params, ...jsonBody(representationAnswer) },
      responses: responses(representationAnswered, 'Recorded'),
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const answer = c.req.valid('json');
      let challenge: string | null = null;
      let hmac: string | null = null;
      if (answer.agree) {
        const { phone } = (await readMe(c.var, requireSession(c))) as unknown as { phone: string };
        challenge = answer.challengeId;
        const key = c.var.services.env.OTP_HMAC_KEY;
        hmac = await codeHmac(key, challenge, bound(id), phone, answer.code);
      }
      return reply(
        c,
        representationAnswered,
        await runAsUser<{ id: string }>(c, 'owner_answer_representation', {
          p_representation: id,
          p_agree: answer.agree,
          p_challenge: challenge,
          p_code_hmac: hmac,
        }),
      );
    },
  );
