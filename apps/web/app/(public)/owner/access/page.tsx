import type { Metadata } from 'next';
import { OwnerAccess } from '../../../components/public-owner-access';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'صلاحيات دخول الموقع', robots: { index: false } };

export default async function OwnerAccessPage() {
  await requirePortals();
  return (
    <PortalFrame portal="owner" path="/owner/access" title="صلاحيات دخول الموقع">
      <OwnerAccess />
    </PortalFrame>
  );
}
