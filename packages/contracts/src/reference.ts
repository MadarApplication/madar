import { z } from 'zod';
import { MEASURES, SPEC_CODES } from './properties';

export const area = z.object({
  id: z.uuid(),
  code: z.string(),
  nameAr: z.string(),
  industrial: z.boolean(),
  commercial: z.boolean(),
});
export const segment = z.enum(['industrial', 'commercial']);
export const propertyType = z.object({
  code: z.string(),
  nameAr: z.string(),
  segment,
  /** What each part of such a property is asked for, besides its area. */
  measures: z.array(z.enum(MEASURES)),
  specs: z.array(z.enum(SPEC_CODES)),
});
export type PropertyType = z.infer<typeof propertyType>;
export const referenceResponse = z.object({
  areas: z.array(area),
  propertyTypes: z.array(propertyType),
  /** Null until the lawyer's text is published. Customer login stays closed until then. */
  privacyVersionId: z.uuid().nullable(),
  /** The public key of the Turnstile widget. Null where no check is configured. */
  humanCheckSiteKey: z.string().nullable(),
  /** The R2 portals. Off wherever they are not switched on. */
  portals: z.boolean(),
});

export const contentKind = z.enum(['privacy', 'terms', 'ack', 'owner_consent']);
export const content = z.object({
  id: z.uuid(),
  kind: contentKind,
  versionNo: z.number().int(),
  body: z.string(),
  publishedAt: z.iso.datetime({ offset: true }),
});
export type Content = z.output<typeof content>;

/** The database holds the full rules for these values and rejects unknown keys (BR-42). */
export const policyValues = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));
export const policy = z.object({
  versionNo: z.number().int(),
  effectiveAt: z.iso.datetime({ offset: true }),
  values: policyValues,
});
export const issuePolicyRequest = z.object({
  values: policyValues,
  reason: z.string().trim().min(3).max(500),
  effectiveAt: z.iso.datetime({ offset: true }).optional(),
});
