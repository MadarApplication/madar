'use client';
import type { EvidenceLink } from '@madar/ui';
import { useSay } from './design-frame';

/** Invented properties and proofs, for the internal design pages only. */
type Pair = [ar: string, en: string];
export interface DemoProperty {
  refNo: string;
  type: 'factory' | 'warehouse' | 'shop' | 'showroom';
  area: Pair;
  size: string;
  /** Piastres. */
  price: string;
  /** How many of the five proofs are recorded. */
  proven: number;
}

const RAMADAN: Pair = ['العاشر من رمضان', '10th of Ramadan'];
const NASR: Pair = ['مدينة نصر', 'Nasr City'];
const FIFTH: Pair = ['التجمع الخامس', 'Fifth Settlement'];

export const DEMO_PROPERTIES: DemoProperty[] = (
  [
    ['factory', RAMADAN, '2,000', '5000000000', 5],
    ['warehouse', RAMADAN, '1,200', '1850000000', 3],
    ['shop', NASR, '85', '720000000', 4],
    ['showroom', FIFTH, '260', '3100000000', 2],
    ['shop', FIFTH, '60', '640000000', 0],
    ['warehouse', RAMADAN, '3,400', '4200000000', 4],
    ['factory', RAMADAN, '900', '1500000000', 1],
    ['showroom', NASR, '180', '2250000000', 5],
  ] satisfies [DemoProperty['type'], Pair, string, string, number][]
).map(([type, area, size, price, proven], i) => ({
  refNo: `DEMO-L-2026-${String(i + 1).padStart(6, '0')}`,
  type,
  area,
  size,
  price,
  proven,
}));

/** The proofs come in order here. Real ones can arrive out of order. */
function useProofs(all: { id: string; label: Pair; detail: Pair }[]) {
  const say = useSay();
  return (proven: number): EvidenceLink[] =>
    all.map(({ id, label, detail }, i) => ({
      id,
      label: say(...label),
      state: i < proven ? 'proven' : i === proven ? 'next' : 'missing',
      ...(i < proven && { detail: say(...detail) }),
    }));
}

/** BR-29, BR-69 and BR-70. */
export const usePropertyProofs = () =>
  useProofs([
    {
      id: 'data',
      label: ['البيانات والصور', 'Data and photos'],
      detail: ['2 نوفمبر', '2 November'],
    },
    {
      id: 'title',
      label: ['مستند الملكية', 'Ownership document'],
      detail: ['4 نوفمبر', '4 November'],
    },
    { id: 'first', label: ['مراجعة أولى', 'First review'], detail: ['5 نوفمبر', '5 November'] },
    {
      id: 'second',
      label: ['مراجعة من شخص تاني', 'Second review, by someone else'],
      detail: ['7 نوفمبر', '7 November'],
    },
    {
      id: 'consent',
      label: ['موافقة المالك', 'Owner’s consent'],
      detail: ['8 نوفمبر', '8 November'],
    },
  ]);

/** BR-11, BR-13, BR-17, BR-24, BR-43 and BR-45. */
export const useDealProofs = () =>
  useProofs([
    {
      id: 'ack',
      label: ['الإقرار', 'Acknowledgment'],
      detail: ['3 نوفمبر، بكود الموبايل', '3 November, by mobile code'],
    },
    {
      id: 'protection',
      label: ['الحماية', 'Protection'],
      detail: ['سارية لحد 3 نوفمبر 2027', 'Until 3 November 2027'],
    },
    { id: 'viewing', label: ['المعاينة', 'Viewing'], detail: ['9 نوفمبر', '9 November'] },
    {
      id: 'contract',
      label: ['العقد', 'Contract'],
      detail: ['نسخة 2، القيمة متراجعة', 'Version 2, value checked'],
    },
    { id: 'payment', label: ['أول دفعة', 'First payment'], detail: ['24 نوفمبر', '24 November'] },
    { id: 'approval', label: ['الاعتماد', 'Approval'], detail: ['26 نوفمبر', '26 November'] },
  ]);
