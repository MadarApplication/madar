import { z } from 'zod';
import { readNumber } from './money';
import { OPERATIONS } from './properties';
import { segment } from './reference';

/** BR-58. Reserved, rented, sold and expired come with deals. */
export const LISTING_STATES = [
  'draft',
  'published',
  'paused',
  'reserved',
  'rented',
  'sold',
  'expired',
] as const;
export type ListingState = (typeof LISTING_STATES)[number];
export const LISTING_BLOCKERS = [
  'not_verified',
  'offer_removed',
  'component_locked',
  'no_price',
  'owner_consent',
  'owner_agreement',
  'representation',
] as const;

/** A public copy of a photo is this small at most. The browser makes it, the server cleans it. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 2000;
/** What the browser makes it: enough for a phone or a laptop, small enough for a slow line. */
export const PHOTO_SIDE = 1600;

const photo = z.object({ id: z.uuid(), width: z.number().int(), height: z.number().int() });

/** Everything the public may know about one listing. No address, plot, owner or name (BR-30). */
export const publicListing = z.object({
  slug: z.string(),
  refNo: z.string(),
  operation: z.enum(OPERATIONS),
  type: z.string(),
  typeName: z.string(),
  segment,
  area: z.string(),
  areaName: z.string(),
  /** Null only in the preview of a draft that has no price yet. */
  price: z.string().nullable(),
  priceAt: z.string().nullable(),
  whole: z.boolean(),
  landM2: z.number().nullable(),
  areaM2: z.number(),
  heightM: z.number().nullable(),
  powerKva: z.number().nullable(),
  loadingDoors: z.number().nullable(),
  frontageM: z.number().nullable(),
  specs: z.record(z.string(), z.union([z.string(), z.boolean()])),
  publishedAt: z.string().nullable(),
  photos: z.array(photo),
});
export type PublicListing = z.infer<typeof publicListing>;

export const PUBLIC_PAGE_SIZE = 12;
const text = z.string().max(40).optional();
export const publicListingQuery = z.object({
  segment: text,
  operation: text,
  type: text,
  area: text,
  minArea: text,
  maxArea: text,
  minFrontage: text,
  page: text,
});

/** A filter that makes no sense is left out, so that a shared link never ends in an error page. */
export function readFilters(raw: z.input<typeof publicListingQuery>) {
  const oneOf = <T extends string>(values: readonly T[], v: string | undefined) =>
    values.find((x) => x === v);
  const size = (v: string | undefined) => {
    const n = v ? readNumber(v) : Number.NaN;
    return n > 0 && n <= 10_000_000 ? n : undefined;
  };
  const page = Number(raw.page);
  return {
    segment: oneOf(segment.options, raw.segment),
    operation: oneOf(OPERATIONS, raw.operation),
    type: raw.type || undefined,
    area: raw.area || undefined,
    minArea: size(raw.minArea),
    maxArea: size(raw.maxArea),
    minFrontage: size(raw.minFrontage),
    page: Number.isInteger(page) && page > 0 && page <= 10_000 ? page : 1,
  };
}
export const publicListingPage = z.object({
  total: z.number().int(),
  listings: z.array(publicListing),
});
export const publicListingView = z.discriminatedUnion('available', [
  z.object({ available: z.literal(true), listing: publicListing }),
  z.object({ available: z.literal(false), similar: z.array(publicListing) }),
]);
export const publicCounts = z.object({
  industrial: z.number().int().optional(),
  commercial: z.number().int().optional(),
});

export const listing = z.object({
  id: z.uuid(),
  refNo: z.string(),
  scopeId: z.uuid(),
  state: z.enum(LISTING_STATES),
  slug: z.string(),
  price: z.string().nullable(),
  askedPrice: z.string().nullable(),
  version: z.number().int(),
  publishedAt: z.string().nullable(),
  publishedBy: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  everPublished: z.boolean(),
  blockers: z.array(z.enum(LISTING_BLOCKERS)),
  preview: publicListing,
  media: z.array(z.object({ id: z.uuid(), documentId: z.uuid() })),
});
export type Listing = z.infer<typeof listing>;
export const propertyListings = z.object({
  can: z.object({
    create: z.boolean(),
    edit: z.boolean(),
    price: z.boolean(),
    publish: z.boolean(),
  }),
  listings: z.array(listing),
});
export type PropertyListings = z.infer<typeof propertyListings>;

export const createListingRequest = z.object({ scopeId: z.uuid() });
export const publishListingRequest = z.object({
  version: z.number().int(),
  ownerAgreed: z.boolean(),
});
export const listingChanged = z.object({ id: z.uuid() });
