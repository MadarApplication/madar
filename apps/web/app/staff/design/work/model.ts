/** The shapes of the demo's records. They follow document 06, and are not a contract with the API. */
export type Pair = readonly [ar: string, en: string];

export type AreaKey = 'ramadan' | 'nasr' | 'fifth';
export type PropertyType =
  'factory' | 'warehouse' | 'industrial-land' | 'shop' | 'showroom' | 'mall-unit';
export type Operation = 'sale' | 'rent';

export type PersonKey =
  | 'salma'
  | 'hoda'
  | 'amr'
  | 'mona'
  | 'ramy'
  | 'youssef'
  | 'noha'
  | 'tarek'
  | 'dina'
  | 'sherif'
  | 'laila';

/** Verification of the property. What the public sees is the listing, which has its own states. */
export type PropertyState = 'draft' | 'checking' | 'second' | 'returned' | 'verified';
/** BR-58. */
export type ListingState = 'none' | 'published' | 'paused' | 'reserved' | 'rented' | 'sold';
/** BR-70. */
export type ConsentState = 'none' | 'agreed' | 'verbal' | 'refused';

export interface Step {
  by: PersonKey;
  at: string;
}
export interface Property {
  ref: string;
  name: Pair;
  type: PropertyType;
  area: AreaKey;
  size: number;
  op: Operation;
  /** Piastres. Rent is by the month. */
  price: string;
  state: PropertyState;
  listing: ListingState;
  consent: ConsentState;
  added: Step;
  source: Pair;
  /** The ownership document is in the file. */
  titleAt: string | null;
  first: Step | null;
  second: Step | null;
  /** Why the reviewer sent it back. */
  returned: Pair | null;
  /** BR-30: for the team only. */
  address: Pair;
  owner: Pair;
}

export const STAGES = [
  'new',
  'contacted',
  'qualified',
  'scheduled',
  'viewed',
  'negotiation',
  'deal',
] as const;
export type OpenStage = (typeof STAGES)[number];
/** Closed requests stay in the list and leave the board and the map. */
export type Stage = OpenStage | 'won' | 'lost';
export const SOURCES = ['listing', 'form', 'whatsapp', 'phone', 'advert', 'referral'] as const;
export type Source = (typeof SOURCES)[number];
/** `none`: the client asked for something in general, so there is nothing to acknowledge yet. */
export type AckState = 'none' | 'pending' | 'complete';

export const ACTIVITY_KINDS = ['call', 'whatsapp', 'visit', 'note'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface LogLine {
  at: string;
  /** Null when the system or the client did it. */
  by: PersonKey | null;
  text: Pair;
}
export interface WorkRequest {
  ref: string;
  /** What the client does. Owners and brokers see this and never who the client is. */
  activity: Pair;
  client: Pair;
  phone: string;
  op: Operation;
  type: PropertyType;
  area: AreaKey;
  size: number;
  budget: string;
  source: Source;
  property: string | null;
  /** The client's first documented interaction with that listing. BR-13 counts from here. */
  listingAt: string | null;
  stage: Stage;
  /** Only when closed without a deal. */
  lostBecause: Pair | null;
  assignee: PersonKey | null;
  ack: AckState;
  createdAt: string;
  qualifiedAt: string | null;
  lastContactAt: string | null;
  followUpAt: string | null;
  log: LogLine[];
}

export type ViewingState = 'scheduled' | 'attended' | 'cancelled';
export interface Viewing {
  ref: string;
  request: string;
  property: string;
  at: string;
  by: PersonKey;
  /** A public place, never the address (D-14 is still open). */
  meet: Pair;
  state: ViewingState;
  cancelledBecause: Pair | null;
}

export type DealStage =
  'preliminary' | 'documentation' | 'completed' | 'not_completed' | 'cancelled';
export type LineState =
  'expected' | 'pending' | 'due' | 'partly_collected' | 'collected' | 'cancelled';
export interface CommissionLine {
  party: 'client' | 'owner';
  state: LineState;
  net: string;
  vat: string;
  gross: string;
  collected: string;
}
export interface Deal {
  ref: string;
  request: string;
  property: string;
  op: Operation;
  stage: DealStage;
  /** The person who runs it. */
  runBy: PersonKey;
  startedAt: string;
  /** The value in the documented agreement, until a contract gives the final one. */
  agreed: string;
  versions: (Step & { no: number; value: string })[];
  payment: (Step & { how: Pair }) | null;
  confirmed: Step | null;
  approved: Step | null;
  /** Receipts, minus reversals. */
  receipts: (Step & { amount: string })[];
  lines: CommissionLine[];
  /** The owner has a line only with an active agreement (BR-39, BR-70). */
  ownerHasNoLine: Pair | null;
  endedAt: string | null;
  endedBecause: Pair | null;
}

export interface Work {
  properties: Property[];
  requests: WorkRequest[];
  viewings: Viewing[];
  deals: Deal[];
}
