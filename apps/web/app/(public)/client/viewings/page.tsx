import type { Metadata } from 'next';
import { ClientPortal } from '../../../components/public-client-portal';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'معايناتي', robots: { index: false } };

export default async function ClientViewingsPage() {
  await requirePortals();
  return (
    <PortalFrame portal="client" path="/client/viewings" title="معايناتي">
      <ClientPortal page="viewings" />
    </PortalFrame>
  );
}
