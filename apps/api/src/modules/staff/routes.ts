import { createRoute, z } from '@hono/zod-openapi';
import {
  changeStaffPhoneRequest,
  createStaffRequest,
  reopenStaffRequest,
  staffChanged,
  staffList,
  updateStaffRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { expectOk, type Outcome } from '../../lib/outcome';
import { requireSession } from '../../lib/session-cookies';

const params = z.object({ id: z.uuid() });

/** The database checks permission, the second factor and the rules. See BR-62. */
async function run<T>(c: Context<AppContext>, fn: string, args?: Record<string, unknown>) {
  const { accessToken } = requireSession(c);
  return expectOk(await c.var.db.asUser<Outcome<T>>(accessToken, fn, args));
}

/** The database has already cut the old login off, so a failure here leaves nothing usable behind. */
async function closeLogin(c: Context<AppContext>, fn: string, id: string, rest = {}) {
  const args = { p_staff: id, ...rest };
  const { closedLogin } = await run<{ closedLogin: string | null }>(c, fn, args);
  if (closedLogin) {
    try {
      await c.var.auth.removeLogin(closedLogin);
    } catch (error) {
      const { requestId, services } = c.var;
      services.log('error', 'staff.login_not_removed', {
        requestId,
        authUserId: closedLogin,
        error,
      });
    }
  }
}

export const staffRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/staff',
      summary: 'Everyone who works at Madar, including deactivated people',
      responses: responses(staffList, 'The whole list: its size is the size of the team'),
    }),
    async (c) => reply(c, staffList, await run<z.input<typeof staffList>>(c, 'list_staff')),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff',
      summary: 'Add a staff member. They choose their authenticator at the first login.',
      request: jsonBody(createStaffRequest),
      responses: responses(staffChanged, 'Added'),
    }),
    async (c) => {
      const { phone, name, roles, areaIds } = c.req.valid('json');
      const args = { p_phone: phone, p_name: name, p_roles: roles, p_areas: areaIds };
      return reply(c, staffChanged, await run<{ id: string }>(c, 'create_staff', args));
    },
  )
  .openapi(
    createRoute({
      method: 'patch',
      path: '/staff/{id}',
      summary: 'Change name, roles and areas. Takes effect on the next request.',
      request: { params, ...jsonBody(updateStaffRequest) },
      responses: responses(staffChanged, 'Changed'),
    }),
    async (c) => {
      const { version, name, roles, areaIds } = c.req.valid('json');
      const result = await run<{ id: string }>(c, 'update_staff', {
        p_staff: c.req.valid('param').id,
        p_version: version,
        p_name: name,
        p_roles: roles,
        p_areas: areaIds,
      });
      return reply(c, staffChanged, result);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff/{id}/deactivate',
      summary: 'End access at once. Refused while the person has open work.',
      request: { params },
      responses: responses(staffChanged, 'Deactivated'),
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      await closeLogin(c, 'deactivate_staff', id);
      return reply(c, staffChanged, { id });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff/{id}/authenticator/reset',
      summary: 'End all sessions and ask for a new authenticator at the next login',
      request: { params },
      responses: responses(staffChanged, 'Reset'),
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      await closeLogin(c, 'reset_staff_authenticator', id);
      return reply(c, staffChanged, { id });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff/{id}/phone',
      summary:
        'Move the login to a new number. Ends all sessions and asks for a new authenticator.',
      request: { params, ...jsonBody(changeStaffPhoneRequest) },
      responses: responses(staffChanged, 'Changed'),
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const { version, phone } = c.req.valid('json');
      await closeLogin(c, 'change_staff_phone', id, { p_version: version, p_phone: phone });
      return reply(c, staffChanged, { id });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/staff/{id}/reopen',
      summary: 'Let a former employee back. Number, roles and areas are given again.',
      request: { params, ...jsonBody(reopenStaffRequest) },
      responses: responses(staffChanged, 'Reopened'),
    }),
    async (c) => {
      const { version, phone, name, roles, areaIds } = c.req.valid('json');
      const result = await run<{ id: string }>(c, 'reopen_staff', {
        p_staff: c.req.valid('param').id,
        p_version: version,
        p_phone: phone,
        p_name: name,
        p_roles: roles,
        p_areas: areaIds,
      });
      return reply(c, staffChanged, result);
    },
  );
