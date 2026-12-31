import { z } from 'zod';
import { LEAD_STAGES } from './requests';

const count = z.number().int();
const block = <T extends z.ZodType>(item: T) =>
  z.object({ total: count, items: z.array(item) }).optional();
const lead = z.object({
  id: z.uuid(),
  name: z.string(),
  areaName: z.string().nullable(),
  /** What the block is about: a follow-up, the day it arrived or the day a protection lapses. */
  date: z.iso.date().nullable(),
});

/** 12-ui-ux-architecture.md §4. A block that is not of the caller's roles is absent. */
export const home = z.object({
  overdue: block(lead),
  open: block(lead),
  unassigned: block(lead),
  pendingAck: block(lead),
  toSchedule: block(lead),
  completions: block(z.object({ id: z.uuid(), refNo: z.string() })),
  map: z
    .array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        area: z.string(),
        stage: z.enum(LEAD_STAGES),
        mark: z.enum(['onTime', 'late', 'free']),
      }),
    )
    .optional(),
  myProperties: block(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      state: z.string(),
      consent: z.array(z.object({ operation: z.string(), state: z.string() })),
    }),
  ),
});
export type Home = z.infer<typeof home>;

export const protectionQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const protectionPage = z.object({
  total: count,
  protections: z.array(
    z.object({
      id: z.uuid(),
      leadId: z.uuid(),
      name: z.string(),
      propertyRef: z.string(),
      state: z.enum(['provisional', 'active', 'lapsed', 'expired', 'removed']),
      startsAt: z.iso.datetime({ offset: true }),
      endsAt: z.iso.datetime({ offset: true }),
      provisionalUntil: z.iso.datetime({ offset: true }),
      claim: z
        .object({ state: z.enum(['pending', 'accepted', 'refused']), statement: z.string() })
        .nullable(),
    }),
  ),
});
export type ProtectionPage = z.infer<typeof protectionPage>;
