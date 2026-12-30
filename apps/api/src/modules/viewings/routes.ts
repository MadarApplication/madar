import { createRoute, z } from '@hono/zod-openapi';
import {
  attendanceRequest,
  cancelViewingRequest,
  changeViewingRequest,
  leadViewings,
  scheduleViewingRequest,
  viewingChanged,
  viewingsQuery,
  viewingsWeek,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

const params = z.object({ id: z.uuid() });
const changed = responses(viewingChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, viewingChanged, await runAsUser<{ id: string }>(c, fn, args));

/** The database reads this as a time on a clock in Cairo, summer time included. */
const cairo = (date: string, time: string) => `${date} ${time} Africa/Cairo`;

export const viewingRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/viewings',
      summary: 'A week of viewings, and what still waits for someone',
      request: { query: viewingsQuery },
      responses: responses(viewingsWeek, 'The viewings this person may see'),
    }),
    async (c) => {
      const { from, days } = c.req.valid('query');
      return reply(
        c,
        viewingsWeek,
        await runAsUser<z.input<typeof viewingsWeek>>(c, 'list_viewings', {
          p_from: from,
          p_days: days,
        }),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/leads/{id}/viewings',
      summary: 'The viewings of one request, and what may be done about them',
      request: { params },
      responses: responses(leadViewings, 'Newest first'),
    }),
    async (c) =>
      reply(
        c,
        leadViewings,
        await runAsUser<z.input<typeof leadViewings>>(c, 'lead_viewings', {
          p_lead: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/leads/{id}/viewings',
      summary: 'Set a viewing for a qualified request',
      request: { params, ...jsonBody(scheduleViewingRequest) },
      responses: changed,
    }),
    (c) => {
      const { date, time, meetingPoint, listingRef } = c.req.valid('json');
      return run(c, 'schedule_viewing', {
        p_lead: c.req.valid('param').id,
        p_starts_at: cairo(date, time),
        p_meeting_point: meetingPoint,
        p_listing_ref: listingRef,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/viewings/{id}/change',
      summary: 'Another time or place. A new code is sent',
      request: { params, ...jsonBody(changeViewingRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, date, time, meetingPoint } = c.req.valid('json');
      return run(c, 'change_viewing', {
        p_viewing: c.req.valid('param').id,
        p_version: version,
        p_starts_at: cairo(date, time),
        p_meeting_point: meetingPoint,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/viewings/{id}/cancel',
      summary: 'Cancel with a reason; the request is qualified again',
      request: { params, ...jsonBody(cancelViewingRequest) },
      responses: changed,
    }),
    (c) => {
      const { version, reason, note } = c.req.valid('json');
      return run(c, 'cancel_viewing', {
        p_viewing: c.req.valid('param').id,
        p_version: version,
        p_reason: reason,
        p_note: note,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/viewings/{id}/attendance',
      summary: 'Record attendance with the code the client gives (BR-17, BR-18)',
      request: { params, ...jsonBody(attendanceRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'record_attendance', {
        p_viewing: c.req.valid('param').id,
        p_code: c.req.valid('json').code,
      }),
  );
