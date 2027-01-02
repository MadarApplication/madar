import { z } from 'zod';

/** What entries are about. Filters offer these; an entry may name something newer. */
export const AUDIT_RECORDS = [
  'account',
  'staff',
  'policy',
  'document',
  'property',
  'deal',
  'claim',
  'audit',
] as const;
export const AUDIT_RESULTS = ['ok', 'refused'] as const;

export const auditQuery = z.object({
  /** `nextBefore` of the page before this one. */
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  since: z.iso.datetime({ offset: true }).optional(),
  /** Only what this staff member did. */
  staff: z.uuid().optional(),
  recordType: z.enum(AUDIT_RECORDS).optional(),
  recordId: z.string().max(64).optional(),
  result: z.enum(AUDIT_RESULTS).optional(),
});

/** `action`, `recordType` and `detail` stay open: a new kind of entry must never break the page. */
export const auditEntry = z.object({
  id: z.number().int(),
  at: z.iso.datetime({ offset: true }),
  action: z.string(),
  result: z.enum(AUDIT_RESULTS),
  detail: z.record(z.string(), z.unknown()),
  recordType: z.string().nullable(),
  recordId: z.string().nullable(),
  recordName: z.string().nullable(),
  /** Null when the system did it. `roles` are the ones held at that moment. */
  actor: z
    .object({ id: z.uuid(), name: z.string().nullable(), roles: z.array(z.string()) })
    .nullable(),
});
export type AuditEntry = z.infer<typeof auditEntry>;
export const auditPage = z.object({
  entries: z.array(auditEntry),
  nextBefore: z.number().int().nullable(),
});
export type AuditPage = z.infer<typeof auditPage>;
