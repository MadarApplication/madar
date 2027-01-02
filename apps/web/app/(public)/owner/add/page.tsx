import type { Metadata } from 'next';
import { OwnerAddProperty } from '../../../components/public-owner-add';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'إضافة عقار', robots: { index: false } };

export default async function OwnerAddPage() {
  await requirePortals();
  return (
    <PortalFrame portal="owner" path="/owner/add" title="إضافة عقار">
      <OwnerAddProperty />
    </PortalFrame>
  );
}
