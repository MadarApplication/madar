import type { Metadata } from 'next';
import { OwnerPortal } from '../../../components/public-owner-portal';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'العملاء المحميون', robots: { index: false } };

export default async function OwnerProtectionsPage() {
  await requirePortals();
  return (
    <PortalFrame portal="owner" path="/owner/protections" title="العملاء المحميون">
      <OwnerPortal page="protections" />
    </PortalFrame>
  );
}
