import { publicCounts, publicListingPage, referenceResponse } from '@madar/contracts';
import { cache } from 'react';
import type { Door, Sector } from '../components/public-finder';
import { readPublic } from './server-api';

/** The choices of each door, from the lists that staff keep. Empty while they cannot be read. */
export const readDoors = cache(async (): Promise<Record<Sector, Door>> => {
  const reference = await readPublic('/reference', referenceResponse);
  const door = (segment: Sector): Door => ({
    types: (reference?.propertyTypes ?? [])
      .filter((t) => t.segment === segment)
      .map((t) => ({ value: t.code, label: t.nameAr })),
    areas: (reference?.areas ?? [])
      .filter((a) => a[segment])
      .map((a) => ({ value: a.code, label: a.nameAr })),
  });
  return { industrial: door('industrial'), commercial: door('commercial') };
});

export const readListings = (query = '') =>
  readPublic(`/public/listings${query}`, publicListingPage);
export const readCounts = () => readPublic('/public/counts', publicCounts);
