import { z } from 'zod';
import { DOCUMENT_KINDS, documentView } from './documents';
import { FIELD_MESSAGES } from './messages';
import { egyptianMobile } from './phone';
import type { StaffRole } from './permissions';

export const PROPERTY_STATES = [
  'draft',
  'first_review',
  'second_review',
  'returned',
  'verified',
] as const;
export type PropertyState = (typeof PROPERTY_STATES)[number];

/** BR-74 with the additions of C-36. */
export const PROPERTY_SOURCES = [
  'collector',
  'sales',
  'marketing',
  'owner',
  'referrer',
  'broker',
  'external',
] as const;
export type PropertySource = (typeof PROPERTY_SOURCES)[number];
/** What a person may pick. The other two come only from a referral or an advert (D-61). */
export const HAND_SOURCES: readonly PropertySource[] = PROPERTY_SOURCES.filter(
  (s) => s !== 'referrer' && s !== 'external',
);
/** These two name a person, whose incentive depends on it. */
export const PERSON_SOURCES: readonly PropertySource[] = ['collector', 'sales'];

/** What the person may say about a property they add. The database checks the same. */
export function sourcesFor(roles: readonly string[]): PropertySource[] {
  const has = (...any: StaffRole[]) => any.some((r) => roles.includes(r));
  if (!has('sales', 'sales_manager')) return ['collector'];
  return HAND_SOURCES.filter((s) => s !== 'collector' || has('data_collector'));
}

export const OPERATIONS = ['rent', 'sale'] as const;
export type Operation = (typeof OPERATIONS)[number];
export const MEASURES = ['height', 'power', 'doors', 'frontage'] as const;
export type Measure = (typeof MEASURES)[number];
/** Details of the property itself. True means that the answer is yes or no, false that it is text. */
export const SPECS = {
  activity: false,
  utilities: false,
  floor: false,
  fire_system: true,
  crane: true,
  building_licence: true,
  corner: true,
  parking: true,
} as const;
export type Spec = keyof typeof SPECS;
export const SPEC_CODES = Object.keys(SPECS) as [Spec, ...Spec[]];
export const COMPONENT_KINDS = ['whole', 'building', 'floor', 'unit'] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

const text = (max: number) => z.string().trim().min(1).max(max);
/** A field that a person left empty means that nothing is known yet. */
const optionalText = (min: number, max: number) =>
  z.string().trim().min(min, FIELD_MESSAGES.TOO_SHORT).max(max, FIELD_MESSAGES.TOO_LONG).nullable();
const amount = (max: number, decimals = 2) =>
  z
    .number({ error: FIELD_MESSAGES.NUMBER_INVALID })
    .positive(FIELD_MESSAGES.NUMBER_INVALID)
    .max(max, FIELD_MESSAGES.NUMBER_INVALID)
    .refine((n) => Number(n.toFixed(decimals)) === n, FIELD_MESSAGES.NUMBER_INVALID);
/** Piastres as a string. The limit is far above any property and inside a bigint. */
const price = z.string().regex(/^[1-9]\d{0,14}$/, FIELD_MESSAGES.PRICE_INVALID);

export const measures = z.object({
  areaM2: amount(99_999_999),
  heightM: amount(999).nullable(),
  powerKva: amount(1_000_000, 0).nullable(),
  /** Zero is an answer here. */
  loadingDoors: z
    .number({ error: FIELD_MESSAGES.COUNT_INVALID })
    .int(FIELD_MESSAGES.COUNT_INVALID)
    .min(0, FIELD_MESSAGES.COUNT_INVALID)
    .max(999, FIELD_MESSAGES.COUNT_INVALID)
    .nullable(),
  frontageM: amount(99_999).nullable(),
});
export type Measures = z.infer<typeof measures>;

const facts = z.object({
  type: z.string().min(1, FIELD_MESSAGES.CHOICE_REQUIRED).max(60),
  areaId: z.uuid(FIELD_MESSAGES.CHOICE_REQUIRED),
  name: z.string().trim().min(2, FIELD_MESSAGES.PROPERTY_NAME).max(120, FIELD_MESSAGES.TOO_LONG),
  landM2: amount(99_999_999).nullable(),
  specs: z.partialRecord(z.enum(SPEC_CODES), z.union([text(120), z.boolean()])),
  /** Everything from here on is for the team and never public (BR-30). */
  address: optionalText(3, 300),
  plot: optionalText(1, 60),
  ownerName: optionalText(2, 120),
  ownerPhone: egyptianMobile.nullable(),
  /** The owner was told that Madar has their number, and why (BR-64). */
  ownerInformed: z.boolean(),
  represented: z.boolean(),
  location: z.object({ lat: z.number(), lng: z.number() }).nullable(),
});
type Facts = z.infer<typeof facts>;
const ownerRules = (
  v: Pick<Facts, 'ownerName' | 'ownerPhone' | 'ownerInformed'>,
  ctx: z.RefinementCtx,
) => {
  const say = (path: string, message: string) =>
    ctx.addIssue({ code: 'custom', path: [path], message });
  if (v.ownerPhone && !v.ownerName) say('ownerName', FIELD_MESSAGES.OWNER_NAME);
  if (v.ownerName && !v.ownerPhone) say('ownerPhone', FIELD_MESSAGES.PHONE_INVALID);
  if (v.ownerPhone && !v.ownerInformed) say('ownerInformed', FIELD_MESSAGES.OWNER_INFORMED);
};

export const createPropertyRequest = facts
  .extend({
    source: z.enum(PROPERTY_SOURCES),
    measures,
    /** Of the whole property. Parts are added on its page. */
    offers: z
      .array(z.object({ operation: z.enum(OPERATIONS), price: price.nullable() }))
      .max(2)
      .refine((o) => new Set(o.map((x) => x.operation)).size === o.length),
  })
  .superRefine(ownerRules);
export type CreateProperty = z.input<typeof createPropertyRequest>;
const version = z.number().int().positive();
export const updatePropertyRequest = facts.extend({ version }).superRefine(ownerRules);
export type UpdateProperty = z.input<typeof updatePropertyRequest>;

export const setPartsRequest = z.object({
  version,
  components: z
    .array(
      measures.extend({
        id: z.uuid().nullable(),
        name: z.string().trim().min(1, FIELD_MESSAGES.PART_NAME).max(80, FIELD_MESSAGES.TOO_LONG),
        kind: z.enum(COMPONENT_KINDS),
      }),
    )
    .min(1)
    .max(100)
    .superRefine((parts, ctx) => {
      const names = parts.map((p) => p.name);
      names.forEach((name, i) => {
        if (names.indexOf(name) !== i)
          ctx.addIssue({
            code: 'custom',
            path: [i, 'name'],
            message: FIELD_MESSAGES.PART_NAME_TWICE,
          });
      });
    }),
  facilities: z
    .array(
      z.object({
        name: z.string().trim().min(1, FIELD_MESSAGES.PART_NAME).max(80, FIELD_MESSAGES.TOO_LONG),
        capacity: optionalText(1, 80),
        usageRight: optionalText(1, 160),
      }),
    )
    .max(50),
});
export type SetParts = z.input<typeof setPartsRequest>;

export const addScopeRequest = z
  .object({
    operation: z.enum(OPERATIONS),
    /** Null for the whole property. */
    part: z
      .object({
        name: z.string().trim().min(1, FIELD_MESSAGES.PART_NAME).max(80, FIELD_MESSAGES.TOO_LONG),
        componentIds: z.array(z.uuid()).min(1, FIELD_MESSAGES.CHOICE_REQUIRED).max(100),
      })
      .nullable(),
    price: price.nullable(),
  })
  // BR-27. The database refuses it as well.
  .refine((v) => v.operation === 'rent' || v.part === null, {
    path: ['part'],
    message: FIELD_MESSAGES.SALE_WHOLE,
  });
export type AddScope = z.input<typeof addScopeRequest>;
export const scopePriceRequest = z.object({ price });

export const submitPropertyRequest = z.object({ version });
const reason = (max: number) =>
  z.string().trim().min(3, FIELD_MESSAGES.REASON_REQUIRED).max(max, FIELD_MESSAGES.TOO_LONG);
export const reopenPropertyRequest = z.object({ version, reason: reason(500) });
export const reviewPropertyRequest = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('approve'),
    version,
    checklist: z.object({
      ownership: z.literal(true),
      owner: z.literal(true),
      licence: z.enum(['checked', 'not_needed']),
      /** Only when someone acts for the owner. */
      authority: z.literal(true).optional(),
    }),
    /** The papers that were on the reviewer's screen. */
    documentIds: z.array(z.uuid()).max(100),
  }),
  z.object({ decision: z.literal('return'), version, notes: reason(1000) }),
]);
export type ReviewProperty = z.input<typeof reviewPropertyRequest>;
export const sourceChangeRequest = z
  .object({
    source: z.enum(PROPERTY_SOURCES, FIELD_MESSAGES.CHOICE_REQUIRED),
    staffId: z.uuid().nullable(),
    reason: reason(500),
  })
  .refine((v) => PERSON_SOURCES.includes(v.source) === (v.staffId !== null), {
    path: ['staffId'],
    message: FIELD_MESSAGES.CHOICE_REQUIRED,
  });
export type SourceChange = z.input<typeof sourceChangeRequest>;
export const decideSourceRequest = z.object({ approve: z.boolean() });

export const PROPERTY_SORTS = ['added', 'name', 'size', 'state'] as const;
/** `a,b` in the address. Types and areas are data, so an unknown one simply finds nothing. */
const several = z
  .string()
  .max(500)
  .transform((v) => v.split(',').filter(Boolean));
export const propertyQuery = z.object({
  q: z.string().max(120).optional(),
  type: several.optional(),
  area: several.optional(),
  state: several.pipe(z.array(z.enum(PROPERTY_STATES))).optional(),
  /** Only what the caller can act on now. */
  waiting: z.enum(['1']).optional(),
  sort: z.enum(PROPERTY_SORTS).default('added'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});

const when = z.iso.datetime({ offset: true });
export const propertyRow = z.object({
  id: z.uuid(),
  refNo: z.string(),
  name: z.string(),
  type: z.string(),
  areaId: z.uuid(),
  areaName: z.string(),
  size: z.number(),
  state: z.enum(PROPERTY_STATES),
  stateAt: when,
  /** Null when the owner added it (D-133). */
  addedBy: z.string().nullable(),
  photos: z.number().int(),
  offers: z.array(
    z.object({ operation: z.enum(OPERATIONS), whole: z.boolean(), price: z.string().nullable() }),
  ),
});
export type PropertyRow = z.infer<typeof propertyRow>;
export const propertyPage = z.object({
  properties: z.array(propertyRow),
  total: z.number().int(),
});

export const property = z.object({
  id: z.uuid(),
  refNo: z.string(),
  version,
  name: z.string(),
  type: z.string(),
  areaId: z.uuid(),
  areaName: z.string(),
  landM2: z.number().nullable(),
  specs: z.partialRecord(z.enum(SPEC_CODES), z.union([z.string(), z.boolean()])),
  state: z.enum(PROPERTY_STATES),
  stateAt: when,
  round: z.number().int(),
  addedBy: z.string().nullable(),
  addedAt: when,
  /** How many buildings an owner said there are. Staff record the buildings themselves. */
  buildings: z.number().int().nullable(),
  /** Needed before the reviews can start. */
  missing: z.array(z.enum(['address', 'owner', 'offer', 'price'])),
  address: z.string().nullable(),
  plot: z.string().nullable(),
  represented: z.boolean(),
  location: z.object({ lat: z.number(), lng: z.number() }).nullable(),
  owner: z.object({ name: z.string(), phone: z.string() }).nullable(),
  /** A collector sees only the owners they entered. */
  ownerHidden: z.boolean(),
  components: z.array(
    measures.extend({
      id: z.uuid(),
      refNo: z.string(),
      name: z.string(),
      kind: z.enum(COMPONENT_KINDS),
    }),
  ),
  facilities: z.array(
    z.object({
      name: z.string(),
      capacity: z.string().nullable(),
      usageRight: z.string().nullable(),
    }),
  ),
  scopes: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      operation: z.enum(OPERATIONS),
      whole: z.boolean(),
      name: z.string().nullable(),
      price: z.string().nullable(),
      priceAt: when.nullable(),
      componentIds: z.array(z.uuid()),
    }),
  ),
  documents: z.array(documentView),
  reviews: z.array(
    z.object({
      round: z.number().int(),
      step: z.number().int(),
      decision: z.enum(['approve', 'return']),
      notes: z.string().nullable(),
      by: z.string(),
      at: when,
    }),
  ),
  source: z.object({ kind: z.enum(PROPERTY_SOURCES), staff: z.string().nullable(), at: when }),
  sourceRequest: z
    .object({
      id: z.uuid(),
      kind: z.enum(PROPERTY_SOURCES),
      staff: z.string().nullable(),
      reason: z.string(),
      by: z.string(),
      at: when,
    })
    .nullable(),
  /** Other properties in the area on the same plot or with the same owner (BR-61). */
  lookAlikes: z.array(
    z.object({
      id: z.uuid(),
      refNo: z.string(),
      name: z.string(),
      samePlot: z.boolean(),
      sameOwner: z.boolean(),
    }),
  ),
  /** What the caller may do now. Screens ask this and hold no rule of their own. */
  /** Sold through Madar: the record is closed (BR-59). */
  sold: z.boolean(),
  can: z.object({
    edit: z.boolean(),
    offer: z.boolean(),
    price: z.boolean(),
    submit: z.boolean(),
    reopen: z.boolean(),
    papers: z.boolean(),
    review: z.boolean(),
    reviewBlocked: z.enum(['REVIEWER_IS_ADDER', 'REVIEWER_IS_EDITOR', 'SAME_REVIEWER']).nullable(),
    askSource: z.boolean(),
    decideSource: z.boolean(),
  }),
  sourcePeople: z.array(
    z.object({ id: z.uuid(), name: z.string(), collects: z.boolean(), sells: z.boolean() }),
  ),
});
export type Property = z.infer<typeof property>;
export const propertyChanged = z.object({ id: z.uuid() });

/** The papers of a property. The others belong to a deal. */
export const PROPERTY_PAPERS = DOCUMENT_KINDS.filter(
  (k) => k === 'ownership' || k === 'licence' || k === 'authority',
);
