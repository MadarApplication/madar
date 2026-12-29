'use client';
import type { Deal } from './model';
import { useNames } from './names';
import { whyNotConfirm } from './rules';
import { useWork } from './store';

export function useDealNames() {
  const n = useNames();
  const { work } = useWork();
  return {
    /** "Sale: Food plant, zone 3". */
    title(d: Deal) {
      const name = this.property(d);
      return n.say(`${n.op(d.op)} ${name}`, `${n.op(d.op)}: ${name}`);
    },
    property: (d: Deal) => n.p(work.properties.find((p) => p.ref === d.property)!.name),
    party(d: Deal, party: 'client' | 'owner') {
      if (party === 'client') {
        return d.op === 'sale' ? n.say('المشتري', 'Buyer') : n.say('المستأجر', 'Tenant');
      }
      return d.op === 'sale' ? n.say('البائع', 'Seller') : n.say('المؤجّر', 'Landlord');
    },
    /** What the deal waits for, and from whom. Null once nothing is left. */
    waitsFor(d: Deal): { what: string; who: string } | null {
      const runner = n.person(d.runBy);
      if (d.stage === 'preliminary') {
        return { what: n.say('بداية التوثيق', 'Documentation to start'), who: runner };
      }
      if (d.stage === 'documentation') {
        const block = whyNotConfirm(d, 'salma');
        if (block === 'contract') return { what: n.say('العقد', 'The contract'), who: runner };
        if (block === 'payment') {
          return { what: n.say('إثبات أول دفعة', 'Proof of the first payment'), who: runner };
        }
        return {
          what: n.say('تأكيد الاكتمال', 'Completion to be confirmed'),
          who: n.say(
            `أي حد مسموح له غير ${n.first(d.runBy)}`,
            `Anyone allowed but ${n.first(d.runBy)}`,
          ),
        };
      }
      const finance = n.say('المالية', 'Finance');
      const state = d.lines[0]?.state;
      if (state === 'pending') {
        return { what: n.say('اعتماد العمولة', 'Commission approval'), who: finance };
      }
      if (state === 'due') return { what: n.say('التحصيل', 'Collection'), who: finance };
      if (state === 'partly_collected') {
        return { what: n.say('باقي التحصيل', 'The rest of the money'), who: finance };
      }
      return null;
    },
  };
}
