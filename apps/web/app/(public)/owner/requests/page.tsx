import type { Metadata } from 'next';
import { OwnerPortal } from '../../../components/public-owner-portal';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'الطلبات الواردة', robots: { index: false } };

export default async function OwnerRequestsPage() {
  await requirePortals();
  return (
    <PortalFrame portal="owner" path="/owner/requests" title="الطلبات الواردة">
      <OwnerPortal page="requests" />
    </PortalFrame>
  );
}
