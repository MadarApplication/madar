import { z } from 'zod';

export const notificationQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
/** `kind` stays open: a new kind of notice must never break the page. */
export const notification = z.object({
  id: z.number().int(),
  kind: z.string(),
  at: z.iso.datetime({ offset: true }),
  read: z.boolean(),
  detail: z.record(z.string(), z.unknown()),
  recordType: z.string().nullable(),
  recordId: z.string().nullable(),
  /** Null when there is none, or when the reader may not see the record any more. */
  recordName: z.string().nullable(),
});
export type Notification = z.infer<typeof notification>;
export const notificationPage = z.object({
  entries: z.array(notification),
  nextBefore: z.number().int().nullable(),
  unread: z.number().int(),
});
export type NotificationPage = z.infer<typeof notificationPage>;
export const readNotificationsRequest = z.object({ upTo: z.number().int().positive() });
export const unreadCount = z.object({ unread: z.number().int() });
