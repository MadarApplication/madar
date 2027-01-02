import { z } from 'zod';

/** The first four are named in the specification. The last two came with properties (D-47). */
export const DOCUMENT_KINDS = [
  'ownership',
  'licence',
  'contract',
  'agreement_evidence',
  'payment_proof',
  'authority',
  'owner_agreement',
  'photo',
  'receipt_proof',
  // BR-04: the papers behind a role.
  'commercial_register',
  'tax_card',
  'broker_registration',
  'national_id',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** What a document can belong to. */
export const DOCUMENT_RECORDS = ['property', 'deal', 'lead', 'verification'] as const;

/** Decision D-28. The database and both buckets hold the same limits, and a test compares them. */
export const DOCUMENT_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;
export type DocumentType = keyof typeof DOCUMENT_TYPES;
export const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;

/**
 * `locked`: it needs a password, so its content cannot be checked. `erased`: an identity card of a
 * person who was anonymised, kept and never opened again (D-113).
 */
export const DOCUMENT_STATES = ['scanning', 'available', 'infected', 'locked', 'erased'] as const;
export type DocumentState = (typeof DOCUMENT_STATES)[number];

/** Sent beside the file, whose bytes are the whole body. */
export const uploadQuery = z.object({
  recordType: z.enum(DOCUMENT_RECORDS),
  recordId: z.uuid(),
  kind: z.enum(DOCUMENT_KINDS),
  /** The version that this one corrects. */
  replaces: z.uuid().optional(),
});
export type UploadQuery = z.infer<typeof uploadQuery>;

export const documentView = z.object({
  id: z.uuid(),
  refNo: z.string(),
  kind: z.enum(DOCUMENT_KINDS),
  mediaType: z.enum(Object.keys(DOCUMENT_TYPES) as [DocumentType, ...DocumentType[]]),
  size: z.number().int(),
  sha256: z.string(),
  state: z.enum(DOCUMENT_STATES),
  uploadedAt: z.iso.datetime({ offset: true }),
  /** Null when the owner sent it. */
  uploadedBy: z.string().nullable(),
  replacesId: z.uuid().nullable(),
  replacedById: z.uuid().nullable(),
});
export type DocumentView = z.infer<typeof documentView>;

export const DOCUMENT_LINK_SECONDS = 60;
export const documentLink = z.object({ url: z.url(), expiresInSeconds: z.number().int() });
