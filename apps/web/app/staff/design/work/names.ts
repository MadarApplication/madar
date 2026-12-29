'use client';
import { type Tone, useLang } from '@madar/ui';
import { useSay } from '../say';
import { nameOf } from './cast';
import type {
  AckState,
  ActivityKind,
  AreaKey,
  ConsentState,
  DealStage,
  LineState,
  ListingState,
  Operation,
  Pair,
  PersonKey,
  PropertyState,
  PropertyType,
  Source,
  Stage,
  ViewingState,
  WorkRequest,
} from './model';
import type { DealProof, MoveBlock, PropertyProof } from './rules';
import { isOpen } from './rules';
import { daysFromToday } from './time';

const AREAS: Record<AreaKey, Pair> = {
  ramadan: ['العاشر من رمضان', '10th of Ramadan'],
  fifth: ['التجمع الخامس', 'Fifth Settlement'],
  nasr: ['مدينة نصر', 'Nasr City'],
};
export const AREA_KEYS = ['ramadan', 'fifth', 'nasr'] as const;
const TYPES: Record<PropertyType, Pair> = {
  factory: ['مصنع', 'Factory'],
  warehouse: ['مخزن', 'Warehouse'],
  'industrial-land': ['أرض صناعية', 'Industrial land'],
  shop: ['محل', 'Shop'],
  showroom: ['معرض', 'Showroom'],
  'mall-unit': ['وحدة في مول', 'Mall unit'],
};
export const TYPE_KEYS = Object.keys(TYPES) as PropertyType[];
const STAGE_NAMES: Record<Stage, Pair> = {
  new: ['جديد', 'New'],
  contacted: ['تم التواصل', 'Contacted'],
  qualified: ['مؤهل', 'Qualified'],
  scheduled: ['معاينة محددة', 'Viewing set'],
  viewed: ['تمت المعاينة', 'Viewed'],
  negotiation: ['تفاوض', 'Negotiation'],
  deal: ['صفقة', 'Deal'],
  won: ['مقفول، ربح', 'Closed, won'],
  lost: ['مقفول، خسارة', 'Closed, lost'],
};
const SOURCE_NAMES: Record<Source, Pair> = {
  listing: ['إعلان على الموقع', 'Listing on the site'],
  form: ['«سيب طلبك»', '“Leave a request”'],
  whatsapp: ['واتساب', 'WhatsApp'],
  phone: ['تليفون', 'Phone'],
  advert: ['إعلان ممول', 'Paid advert'],
  referral: ['ترشيح', 'Referral'],
};
const ACK: Record<AckState, [Tone, Pair]> = {
  none: ['neutral', ['من غير إقرار', 'No ACK yet']],
  pending: ['warning', ['إقرار معلّق', 'ACK pending']],
  complete: ['success', ['إقرار مكتمل', 'ACK complete']],
};
const ACTIVITY_KIND_NAMES: Record<ActivityKind, Pair> = {
  call: ['مكالمة', 'Call'],
  whatsapp: ['واتساب', 'WhatsApp'],
  visit: ['زيارة', 'Visit'],
  note: ['ملاحظة', 'Note'],
};
export const activityKind = (kind: ActivityKind) => ACTIVITY_KIND_NAMES[kind];
const PROPERTY_STATES: Record<PropertyState, [Tone, Pair]> = {
  draft: ['neutral', ['مسودة', 'Draft']],
  checking: ['info', ['قيد التوثيق', 'Being verified']],
  second: ['warning', ['مستني مراجعة تانية', 'Awaiting second review']],
  returned: ['danger', ['راجع بملاحظات', 'Returned']],
  verified: ['success', ['موثق', 'Verified']],
};
const LISTINGS: Record<ListingState, Pair> = {
  none: ['لسه مش معروض', 'Not listed'],
  published: ['منشور', 'Published'],
  paused: ['موقوف', 'Paused'],
  reserved: ['محجوز', 'Reserved'],
  rented: ['اتأجّر', 'Rented'],
  sold: ['اتباع', 'Sold'],
};
const CONSENTS: Record<ConsentState, Pair> = {
  none: ['لسه ما اتطلبتش', 'Not requested yet'],
  agreed: ['وافق كتابةً', 'Agreed in writing'],
  verbal: ['وافق شفهي بس', 'Verbal only'],
  refused: ['رفض', 'Refused'],
};
const VIEWING_STATES: Record<ViewingState, [Tone, Pair]> = {
  scheduled: ['info', ['متحددة', 'Scheduled']],
  attended: ['success', ['تمت', 'Attended']],
  cancelled: ['neutral', ['اتلغت', 'Cancelled']],
};
const DEAL_STAGES: Record<DealStage, [Tone, Pair]> = {
  preliminary: ['info', ['اتفاق مبدئي', 'Preliminary agreement']],
  documentation: ['info', ['قيد التوثيق', 'In documentation']],
  completed: ['success', ['مكتملة', 'Completed']],
  not_completed: ['neutral', ['لم تكتمل', 'Not completed']],
  cancelled: ['neutral', ['ملغاة', 'Cancelled']],
};
const LINE_STATES: Record<LineState, [Tone, Pair]> = {
  expected: ['info', ['متوقعة', 'Expected']],
  pending: ['warning', ['بانتظار الاعتماد', 'Awaiting approval']],
  due: ['warning', ['مستحقة', 'Due']],
  partly_collected: ['warning', ['محصّلة جزئيًا', 'Partly collected']],
  collected: ['success', ['محصّلة', 'Collected']],
  cancelled: ['neutral', ['ملغاة', 'Cancelled']],
};
const DEAL_PROOF_NAMES: Record<DealProof, Pair> = {
  ack: ['الإقرار', 'Acknowledgment'],
  protection: ['الحماية', 'Protection'],
  viewing: ['المعاينة', 'Viewing'],
  contract: ['العقد', 'Contract'],
  payment: ['أول دفعة', 'First payment'],
  approval: ['الاعتماد', 'Approval'],
};
const PROPERTY_PROOF_NAMES: Record<PropertyProof, Pair> = {
  data: ['البيانات والصور', 'Data and photos'],
  title: ['مستند الملكية', 'Ownership document'],
  first: ['المراجعة الأولى', 'First review'],
  second: ['المراجعة التانية', 'Second review'],
  consent: ['موافقة المالك', 'Owner’s consent'],
};

const number = new Intl.NumberFormat('en-US');

/** The words for the demo's records, in the language of the page. */
export function useNames() {
  const say = useSay();
  const english = useLang() === 'en';
  const p = (pair: Pair) => pair[english ? 1 : 0];
  const toned = ([tone, pair]: [Tone, Pair]) => ({ tone, label: p(pair) });
  const stage = (s: Stage) => p(STAGE_NAMES[s]);
  const person = (key: PersonKey) => p(nameOf(key));
  const join = english ? ', ' : '، ';
  return {
    p,
    say,
    join,
    person,
    /** Enough beside a picture of the person. */
    first: (key: PersonKey) => person(key).split(' ')[0]!,
    area: (key: AreaKey) => p(AREAS[key]),
    type: (key: PropertyType) => p(TYPES[key]),
    stage,
    source: (key: Source) => p(SOURCE_NAMES[key]),
    ack: (state: AckState) => toned(ACK[state]),
    propertyState: (state: PropertyState) => toned(PROPERTY_STATES[state]),
    listing: (state: ListingState) => p(LISTINGS[state]),
    consent: (state: ConsentState) => p(CONSENTS[state]),
    viewingState: (state: ViewingState) => toned(VIEWING_STATES[state]),
    dealStage: (s: DealStage) => toned(DEAL_STAGES[s]),
    lineState: (state: LineState) => toned(LINE_STATES[state]),
    dealProof: (proof: DealProof) => p(DEAL_PROOF_NAMES[proof]),
    propertyProof: (proof: PropertyProof) => p(PROPERTY_PROOF_NAMES[proof]),
    op: (op: Operation) => (op === 'sale' ? say('بيع', 'Sale') : say('إيجار', 'Rent')),
    /** What the client wants to do, which is the other side of the listing. */
    wants: (op: Operation) => (op === 'sale' ? say('شراء', 'To buy') : say('إيجار', 'To rent')),
    perMonth: say('في الشهر', 'a month'),
    size: (metres: number) => `${number.format(metres)} ${say('م²', 'm²')}`,
    /** "Late by two days", "today", "in 3 days". */
    due(iso: string) {
      const days = daysFromToday(iso);
      if (days === 0) return say('النهارده', 'Today');
      if (days === 1) return say('بكرة', 'Tomorrow');
      if (days === 2) return say('بعد يومين', 'In 2 days');
      if (days > 2) return say(`بعد ${days} ${days > 10 ? 'يوم' : 'أيام'}`, `In ${days} days`);
      if (days === -1) return say('متأخرة يوم', '1 day late');
      if (days === -2) return say('متأخرة يومين', '2 days late');
      return say(`متأخرة ${-days} ${-days > 10 ? 'يوم' : 'أيام'}`, `${-days} days late`);
    },
    ago(iso: string) {
      const days = -daysFromToday(iso);
      if (days <= 0) return say('النهارده', 'Today');
      if (days === 1) return say('امبارح', 'Yesterday');
      if (days === 2) return say('من يومين', '2 days ago');
      return say(`من ${days} ${days > 10 ? 'يوم' : 'أيام'}`, `${days} days ago`);
    },
    /** The rule that stops a request from moving, in words. */
    whyBlocked(block: MoveBlock) {
      switch (block.rule) {
        case 'same':
          return say('الطلب في المرحلة دي فعلًا', 'It is in this stage already');
        case 'back':
          return say(
            'المراحل بتمشي لقدام. لو الطلب وقف، اقفله بسبب.',
            'Stages only go forward. If it has stopped, close it with a reason.',
          );
        case 'step':
          return say(
            `خطوة خطوة: اللي عليها الدور «${stage(block.next)}».`,
            `One step at a time: “${stage(block.next)}” comes next.`,
          );
        case 'assignee':
          return say('لازم يتسلّم لمسؤول الأول.', 'It needs a person in charge first.');
        case 'ack':
          return say(
            'الحضور مايتسجلش قبل ما الإقرار يكتمل.',
            'Attendance stays locked until the acknowledgment is complete.',
          );
        case 'agreement':
          return say(
            'الصفقة بتتسجل من اتفاق موثق، مش بنقل الكارت.',
            'A deal is recorded from a documented agreement, not by moving the card.',
          );
      }
    },
  };
}
export type Names = ReturnType<typeof useNames>;

/** The mark beside "inbox" in the menu, the same on every demo screen. */
export function inboxCount(n: Names, requests: WorkRequest[]) {
  const value = requests.filter((r) => isOpen(r) && !r.assignee).length;
  return { value, text: n.say(`${value} من غير مسؤول`, `${value} unassigned`) };
}
