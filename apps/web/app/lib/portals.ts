import { referenceResponse } from '@madar/contracts';
import { notFound } from 'next/navigation';
import { askPublic } from './server-api';

/** A portal page does not exist where the portals are switched off. */
export async function requirePortals() {
  const reference = await askPublic('/reference', referenceResponse);
  if (!reference?.portals) notFound();
}
