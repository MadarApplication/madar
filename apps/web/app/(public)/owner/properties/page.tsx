import type { Metadata } from 'next';
import { OwnerPortal } from '../../../components/public-owner-portal';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'عقاراتي', robots: { index: false } };

export default async function OwnerPropertiesPage() {
  await requirePortals();
  return (
    <PortalFrame portal="owner" path="/owner/properties" title="عقاراتي">
      <OwnerPortal page="properties" />
    </PortalFrame>
  );
}
