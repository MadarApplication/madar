import type {
  CommissionLine,
  Deal,
  DealStage,
  LineState,
  Operation,
  Pair,
  PersonKey,
} from './model';
import { propertyRef } from './properties';
import { requestFor } from './requests';
import { at } from './time';

/**
 * BR-08 and BR-09: 1.25% of a sale, a quarter of one month's rent. The VAT rate is an example only:
 * the accountant has not decided it (D-04). In the product all three come from the policy.
 */
export const EXAMPLE_VAT_PERCENT = 14;
export function commissionOn(op: Operation, value: string) {
  const net = op === 'sale' ? (BigInt(value) * 125n) / 10_000n : BigInt(value) / 4n;
  const vat = (net * BigInt(EXAMPLE_VAT_PERCENT)) / 100n;
  return { net: String(net), vat: String(vat), gross: String(net + vat) };
}

interface Seed {
  no: number;
  activity: string;
  property: number;
  op: Operation;
  stage: DealStage;
  runBy: PersonKey;
  started: number;
  /** Pounds of each contract version, with the days ago. */
  versions: [pounds: number, days: number][];
  /** Before there is a contract: the agreed value. */
  agreed?: number;
  paid?: [days: number, how: Pair];
  confirmed?: [by: PersonKey, days: number];
  approved?: number;
  receipts?: [pounds: number, days: number][];
  line: LineState;
  /** The owner's own line, or why there is none. */
  owner: LineState | Pair;
  ended?: [days: number, because: Pair | null];
}

const TRANSFER: Pair = ['تحويل بنكي', 'bank transfer'];
const CHEQUE: Pair = ['شيك مقبول الدفع', 'certified cheque'];
const VERBAL: Pair = [
  'موافقته كانت شفهية، ومفيش اتفاق ساري.',
  'consent was verbal, and there is no active agreement.',
];

const SEEDS: Seed[] = [
  {
    no: 18,
    activity: 'Canned food',
    property: 1,
    op: 'sale',
    stage: 'documentation',
    runBy: 'tarek',
    started: 9,
    versions: [
      [49_500_000, 8],
      [50_000_000, 2],
    ],
    paid: [2, TRANSFER],
    line: 'expected',
    owner: VERBAL,
  },
  {
    no: 16,
    activity: 'Industrial paints',
    property: 8,
    op: 'sale',
    stage: 'documentation',
    runBy: 'noha',
    started: 13,
    versions: [[15_000_000, 6]],
    paid: [3, CHEQUE],
    line: 'expected',
    owner: 'expected',
  },
  {
    no: 19,
    activity: 'Pharma distribution',
    property: 15,
    op: 'rent',
    stage: 'preliminary',
    runBy: 'mona',
    started: 1,
    versions: [],
    agreed: 210_000,
    line: 'expected',
    owner: 'expected',
  },
  {
    no: 17,
    activity: 'Plastic packaging',
    property: 3,
    op: 'sale',
    stage: 'completed',
    runBy: 'tarek',
    started: 24,
    versions: [[31_000_000, 15]],
    paid: [9, TRANSFER],
    confirmed: ['noha', 4],
    line: 'pending',
    owner: 'pending',
    ended: [4, null],
  },
  {
    no: 15,
    activity: 'Footwear',
    property: 21,
    op: 'rent',
    stage: 'completed',
    runBy: 'laila',
    started: 27,
    versions: [[120_000, 21]],
    paid: [18, TRANSFER],
    confirmed: ['hoda', 12],
    approved: 11,
    receipts: [[15_000, 5]],
    line: 'partly_collected',
    owner: ['رفض يوقّع اتفاق.', 'they declined an agreement.'],
    ended: [12, null],
  },
  {
    no: 14,
    activity: 'Jewellery',
    property: 29,
    op: 'sale',
    stage: 'completed',
    runBy: 'laila',
    started: 33,
    versions: [[9_500_000, 27]],
    paid: [23, CHEQUE],
    confirmed: ['salma', 20],
    approved: 18,
    line: 'due',
    owner: VERBAL,
    ended: [20, null],
  },
  {
    no: 13,
    activity: 'Gypsum plant',
    property: 9,
    op: 'sale',
    stage: 'not_completed',
    runBy: 'tarek',
    started: 30,
    versions: [[24_000_000, 22]],
    line: 'cancelled',
    owner: VERBAL,
    ended: [9, ['التمويل ماتوافقش عليه.', 'The buyer’s financing was refused.']],
  },
  {
    no: 12,
    activity: 'Ceramics',
    property: 28,
    op: 'rent',
    stage: 'completed',
    runBy: 'ramy',
    started: 38,
    versions: [[150_000, 34]],
    paid: [31, TRANSFER],
    confirmed: ['hoda', 26],
    approved: 25,
    receipts: [[42_750, 14]],
    line: 'collected',
    owner: VERBAL,
    ended: [26, null],
  },
  {
    no: 11,
    activity: 'Cosmetics',
    property: 14,
    op: 'rent',
    stage: 'cancelled',
    runBy: 'mona',
    started: 20,
    versions: [],
    agreed: 76_000,
    line: 'cancelled',
    owner: 'cancelled',
    ended: [15, ['المالك رجع في كلامه قبل العقد.', 'The owner withdrew before the contract.']],
  },
];

export const dealRef = (no: number) => `DEMO-DEAL-2026-${String(no).padStart(6, '0')}`;
const piastres = (pounds: number) => String(pounds * 100);

export const DEALS: Deal[] = SEEDS.map((s) => {
  const versions = s.versions.map(([pounds, days], i) => ({
    no: i + 1,
    value: piastres(pounds),
    by: s.runBy,
    at: at(-days, '15:48'),
  }));
  const agreed = piastres(s.agreed ?? s.versions[0]?.[0] ?? 0);
  const value = versions.at(-1)?.value ?? agreed;
  const receipts = (s.receipts ?? []).map(([pounds, days]) => ({
    amount: piastres(pounds),
    by: 'youssef' as const,
    at: at(-days, '09:41'),
  }));
  const amounts = commissionOn(s.op, value);
  const line = (party: CommissionLine['party'], state: LineState): CommissionLine => ({
    party,
    state,
    ...amounts,
    // Only the client's line has receipts in this demo.
    collected:
      party === 'client' ? String(receipts.reduce((sum, r) => sum + BigInt(r.amount), 0n)) : '0',
  });
  const ownerHasLine = typeof s.owner === 'string';
  return {
    ref: dealRef(s.no),
    request: requestFor(s.activity),
    property: propertyRef(s.property),
    op: s.op,
    stage: s.stage,
    runBy: s.runBy,
    startedAt: at(-s.started, '11:02'),
    agreed,
    versions,
    payment: s.paid ? { by: s.runBy, at: at(-s.paid[0], '16:10'), how: s.paid[1] } : null,
    confirmed: s.confirmed ? { by: s.confirmed[0], at: at(-s.confirmed[1], '12:20') } : null,
    approved: s.approved === undefined ? null : { by: 'youssef', at: at(-s.approved, '10:05') },
    receipts,
    lines: [line('client', s.line), ...(ownerHasLine ? [line('owner', s.owner as LineState)] : [])],
    ownerHasNoLine: ownerHasLine ? null : (s.owner as Pair),
    endedAt: s.ended ? at(-s.ended[0], '12:20') : null,
    endedBecause: s.ended?.[1] ?? null,
  };
});
