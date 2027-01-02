import { z } from 'zod';
import { FIELD_MESSAGES } from './messages';
import { egyptianMobile } from './phone';

/** The owner's permission to enter for viewings (BR-31). */
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, FIELD_MESSAGES.HOUR_REQUIRED);
/** 0 is Sunday. */
const days = z.array(z.number().int().min(0).max(6)).min(1, FIELD_MESSAGES.DAYS_REQUIRED).max(7);

export const siteAccessRequest = z
  .object({
    personName: z
      .string()
      .trim()
      .min(2, FIELD_MESSAGES.PERSON_NAME)
      .max(120, FIELD_MESSAGES.TOO_LONG),
    personPhone: egyptianMobile,
    days,
    from: clock,
    to: clock,
    expiresOn: z.iso.date(FIELD_MESSAGES.DATE_REQUIRED),
  })
  .refine((v) => v.from < v.to, { path: ['to'], message: FIELD_MESSAGES.HOURS_ORDER });
export const siteAccessStateRequest = z.object({ stopped: z.boolean() });
export const siteAccessChanged = z.object({ id: z.uuid() });

export const siteAccess = z.object({
  /** Both are empty once the person asked for their details to be erased. */
  personName: z.string().nullable(),
  personPhone: z.string().nullable(),
  days,
  from: clock,
  to: clock,
  expiresOn: z.iso.date(),
  stopped: z.boolean(),
  expired: z.boolean(),
});
export type SiteAccess = z.infer<typeof siteAccess>;

export const SITE_ACCESS_PROBLEMS = ['SITE_ACCESS_STOPPED', 'SITE_ACCESS_OUTSIDE'] as const;

export const ownerSiteAccess = z.object({
  properties: z.array(
    z.object({
      propertyId: z.uuid(),
      property: z.string(),
      access: siteAccess.nullable(),
      log: z.array(
        z.object({
          at: z.iso.datetime({ offset: true }),
          /** Only for a request the owner was already shown. Never the client (BR-21). */
          requestNo: z.string().nullable(),
          exception: z.boolean(),
        }),
      ),
    }),
  ),
});
export type OwnerSiteAccess = z.infer<typeof ownerSiteAccess>;
