import { PHOTO_SIDE, type PublicListing } from '@madar/contracts';
import type { DrawnProperty } from '@madar/ui';
import { ar } from '../i18n/ar';

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const showNumber = (value: number) => number.format(value);

/** Written from the facts. Nobody types a title, so nobody can type an address into one (BR-30). */
export const listingTitle = (l: PublicListing) =>
  `${l.typeName} ${showNumber(l.areaM2)} م² ${l.operation === 'sale' ? 'للبيع' : 'للإيجار'} في ${l.areaName}`;

/** What is known about it, in the order a visitor asks. */
export function listingFacts(l: PublicListing): { label: string; value: string }[] {
  const { measures, specs } = ar.properties;
  const facts: [string, string | null][] = [
    ['المساحة', `${showNumber(l.areaM2)} م²`],
    ['مساحة الأرض', l.landM2 === null ? null : `${showNumber(l.landM2)} م²`],
    [measures.height, l.heightM === null ? null : showNumber(l.heightM)],
    [measures.frontage, l.frontageM === null ? null : showNumber(l.frontageM)],
    [measures.power, l.powerKva === null ? null : showNumber(l.powerKva)],
    [measures.doors, l.loadingDoors === null ? null : showNumber(l.loadingDoors)],
    ...Object.entries(l.specs).map(([key, value]): [string, string] => [
      specs[key as keyof typeof specs],
      typeof value === 'boolean' ? (value ? ar.properties.yes : ar.properties.no) : value,
    ]),
  ];
  return facts.flatMap(([label, value]) => (value === null ? [] : [{ label, value }]));
}

/** The few facts that fit on a card. */
export const cardFacts = (l: PublicListing) => listingFacts(l).slice(0, 3);

/** Stands in until there is a photo (D-25). */
export function drawingOf(l: PublicListing): DrawnProperty {
  if (l.type === 'factory' || l.type === 'warehouse') {
    return { kind: l.type, heightM: l.heightM ?? 6, gates: l.loadingDoors ?? 1 };
  }
  return { kind: l.type === 'industrial-land' ? 'land' : 'shop', frontageM: l.frontageM ?? 6 };
}

export const photoUrl = (id: string, base = '/api/v1/public/photos') => `${base}/${id}`;
export const photoBox = (width: number, height: number) => {
  const scale = Math.min(1, PHOTO_SIDE / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
};
