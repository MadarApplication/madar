import { createRoute } from '@hono/zod-openapi';
import {
  type NotificationPage,
  notificationPage,
  notificationQuery,
  readNotificationsRequest,
  unreadCount,
} from '@madar/contracts';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

export const notificationRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/notifications',
      summary: 'What happened that concerns the caller, newest first',
      request: { query: notificationQuery },
      responses: responses(notificationPage, 'One page, and how many are unread in all'),
    }),
    async (c) => {
      const { before, limit } = c.req.valid('query');
      const args = { p_before: before ?? null, p_limit: limit };
      return reply(
        c,
        notificationPage,
        await runAsUser<NotificationPage>(c, 'list_notifications', args),
      );
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/notifications/read',
      summary: 'Mark everything up to one notice as read',
      request: jsonBody(readNotificationsRequest),
      responses: responses(unreadCount, 'What is still unread'),
    }),
    async (c) => {
      const args = { p_up_to: c.req.valid('json').upTo };
      return reply(
        c,
        unreadCount,
        await runAsUser<{ unread: number }>(c, 'read_notifications', args),
      );
    },
  );
