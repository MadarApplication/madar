import { z } from 'zod';
import { FIELD_MESSAGES } from './messages';
import { measures, OPERATIONS, SPEC_CODES } from './properties';

// An owner adds a property (R2, spec 2.1). The number is never asked: it is the one they sign in with.

const name = (max: number) =>
  z.string().trim().min(1, FIELD_MESSAGES.PART_NAME).max(max, FIELD_MESSAGES.TOO_LONG);
const price = z.string().regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID);
const optional = (max: number) => z.string().trim().min(1).max(max).nullable();

const component = z.object({
  name: name(80),
  kind: z.enum(['building', 'floor', 'unit']),
  areaM2: measures.shape.areaM2,
  heightM: measures.shape.heightM,
  powerKva: measures.shape.powerKva,
});
const facility = z.object({ name: name(80), capacity: optional(80), usageRight: optional(160) });
/** A part offered for rent. A sale is of the whole property only (D-08). */
const part = z.object({
  name: name(80),
  /** Which of the buildings, floors and units it is made of, by their place in the list. */
  components: z.array(z.number().int().min(0)).min(1, FIELD_MESSAGES.CHOICE_REQUIRED).max(30),
  price,
});

const division = {
  components: z.array(component).min(1).max(30),
  facilities: z.array(facility).max(20),
  parts: z.array(part).max(30),
};

/** Names are told apart, and a part is made of things that are in the list. */
const fits = (
  v: { components: { name: string }[]; parts: { name: string; components: number[] }[] },
  ctx: z.RefinementCtx,
) => {
  for (const list of ['components', 'parts'] as const) {
    const names = v[list].map((x) => x.name);
    names.forEach((n, i) => {
      if (names.indexOf(n) !== i)
        ctx.addIssue({
          code: 'custom',
          path: [list, i, 'name'],
          message: FIELD_MESSAGES.PART_NAME_TWICE,
        });
    });
  }
  v.parts.forEach((p, i) => {
    if (p.components.some((c) => c >= v.components.length))
      ctx.addIssue({
        code: 'custom',
        path: ['parts', i, 'components'],
        message: FIELD_MESSAGES.CHOICE_REQUIRED,
      });
  });
};

export const ownerAddPropertyRequest = z
  .object({
    type: z.string().min(1, FIELD_MESSAGES.CHOICE_REQUIRED).max(60),
    areaId: z.uuid(FIELD_MESSAGES.CHOICE_REQUIRED),
    name: z.string().trim().min(2, FIELD_MESSAGES.PROPERTY_NAME).max(120, FIELD_MESSAGES.TOO_LONG),
    landM2: measures.shape.areaM2.nullable(),
    specs: z.partialRecord(
      z.enum(SPEC_CODES),
      z.union([z.string().trim().min(1).max(120), z.boolean()]),
    ),
    /** Null or the number of buildings, where there is more than one. */
    buildings: z.number().int().min(2, FIELD_MESSAGES.COUNT_INVALID).max(50).nullable(),
    measures,
    ownerName: z
      .string()
      .trim()
      .min(2, FIELD_MESSAGES.OWNER_NAME)
      .max(120, FIELD_MESSAGES.TOO_LONG),
    /** Of the whole property. */
    offers: z
      .array(z.object({ operation: z.enum(OPERATIONS), price }))
      .max(2)
      .refine((o) => new Set(o.map((x) => x.operation)).size === o.length),
    /** Null: the whole property, in one piece. */
    division: z.object(division).superRefine(fits).nullable(),
  })
  .refine((v) => v.offers.length + (v.division?.parts.length ?? 0) > 0, {
    path: ['offers'],
    message: FIELD_MESSAGES.CHOICE_REQUIRED,
  });
export type OwnerAddProperty = z.input<typeof ownerAddPropertyRequest>;

export const ownerSplitRequest = z
  .object({ version: z.number().int().positive(), ...division })
  .superRefine(fits);
export type OwnerSplit = z.input<typeof ownerSplitRequest>;

export const OWNER_UPLOAD_KINDS = ['photo', 'ownership', 'licence'] as const;
export const ownerUploadQuery = z.object({ kind: z.enum(OWNER_UPLOAD_KINDS) });
export const ownerUpload = z.object({
  id: z.uuid(),
  state: z.enum(['scanning', 'available', 'infected', 'locked']),
});

export const ownerSubmissions = z.object({
  /** The name we already have for this number. */
  name: z.string().nullable(),
  submissions: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      name: z.string(),
      title: z.string(),
      createdAt: z.iso.datetime({ offset: true }),
      version: z.number().int(),
      /** `received`: with the team. `checking`: under the two reviews. */
      state: z.enum(['received', 'checking', 'needs_more']),
      photos: z.number().int(),
      papers: z.number().int(),
      canUpload: z.boolean(),
      canSplit: z.boolean(),
    }),
  ),
});
export type OwnerSubmissions = z.infer<typeof ownerSubmissions>;
