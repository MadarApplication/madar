import type { Metadata } from 'next';
import { OwnerPortal } from '../../components/public-owner-portal';
import { PortalFrame } from '../../components/public-portal-frame';
import { requirePortals } from '../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'الرئيسية', robots: { index: false } };

export default async function OwnerHomePage() {
  await requirePortals();
  return (
    <PortalFrame portal="owner" path="/owner" title="الرئيسية">
      <OwnerPortal page="home" />
    </PortalFrame>
  );
}
