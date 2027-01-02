import { createRoute, z } from '@hono/zod-openapi';
import {
  me,
  otpSendRequest,
  otpSendResponse,
  otpVerifyRequest,
  otpVerifyResponse,
  PERMISSION_SCOPES,
  totpSetupResponse,
  totpVerifyRequest,
} from '@madar/contracts';
import { ApiError } from '../../lib/api-error';
import { humanOnly } from '../../middleware/human';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import {
  clearSession,
  deviceId,
  readAccessToken,
  readRefreshToken,
  requireSession,
  writeSession,
} from '../../lib/session-cookies';
import { readMe, sendCode, startTotpSetup, verifyCode, verifyTotp } from './service';

const done = z.object({ done: z.literal(true) });
const permissions = z.record(z.string(), z.enum(PERMISSION_SCOPES));

export const identityRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'post',
      path: '/otp/send',
      middleware: [humanOnly] as const,
      summary: 'Send a login code. The answer is the same whether or not the number is known.',
      request: jsonBody(otpSendRequest),
      responses: responses(otpSendResponse, 'A code is on its way if the number may log in'),
    }),
    async (c) =>
      reply(
        c,
        otpSendResponse,
        await sendCode(c.var, c.req.valid('json'), deviceId(c), (work) =>
          c.executionCtx.waitUntil(work),
        ),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/otp/verify',
      summary: 'Check a login code and open a session',
      request: jsonBody(otpVerifyRequest),
      responses: responses(otpVerifyResponse, 'Session opened; `next` says what is still needed'),
    }),
    async (c) => {
      const { session, next } = await verifyCode(c.var, c.req.valid('json'));
      writeSession(c, session);
      return reply(c, otpVerifyResponse, { next });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/session/refresh',
      summary: 'Renew the session cookies',
      responses: responses(done, 'Renewed'),
    }),
    async (c) => {
      const token = readRefreshToken(c);
      const session = token ? await c.var.auth.refresh(token) : null;
      if (!session) {
        clearSession(c);
        throw new ApiError('UNAUTHENTICATED');
      }
      writeSession(c, session);
      return reply(c, done, { done: true });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/session/logout',
      summary: 'Close the session',
      responses: responses(done, 'Closed'),
    }),
    async (c) => {
      const token = readAccessToken(c);
      // Cookies go first, so the browser is logged out even when the login service is down.
      clearSession(c);
      if (token) await c.var.auth.signOut(token);
      return reply(c, done, { done: true });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff/session/totp/setup',
      summary: 'Start adding an authenticator app. Refused when one already works.',
      responses: responses(totpSetupResponse, 'Secret to add to the app'),
    }),
    async (c) => reply(c, totpSetupResponse, await startTotpSetup(c.var, requireSession(c))),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff/session/totp',
      summary: 'Raise a staff session with an authenticator code (BR-68)',
      request: jsonBody(totpVerifyRequest),
      responses: responses(done, 'Session raised'),
    }),
    async (c) => {
      const { code, factorId } = c.req.valid('json');
      writeSession(c, await verifyTotp(c.var, requireSession(c), code, factorId));
      return reply(c, done, { done: true });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/me',
      summary: 'The signed-in person',
      responses: responses(me, 'Profile, roles and permissions'),
    }),
    async (c) => reply(c, me, (await readMe(c.var, requireSession(c))) as z.input<typeof me>),
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/me/permissions',
      summary: 'What the signed-in person may do. Empty until the second factor.',
      responses: responses(permissions, 'Permission to scope'),
    }),
    async (c) => {
      const profile = (await readMe(c.var, requireSession(c))) as z.input<typeof me>;
      return reply(c, permissions, profile.permissions);
    },
  );
