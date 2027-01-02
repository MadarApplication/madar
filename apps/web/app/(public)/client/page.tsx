import type { Metadata } from 'next';
import { ClientPortal } from '../../components/public-client-portal';
import { PortalFrame } from '../../components/public-portal-frame';
import { requirePortals } from '../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'طلباتي', robots: { index: false } };

export default async function ClientRequestsPage() {
  await requirePortals();
  return (
    <PortalFrame portal="client" path="/client" title="طلباتي">
      <ClientPortal page="requests" />
    </PortalFrame>
  );
}
