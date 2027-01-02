import type { Metadata } from 'next';
import { OwnerPortal } from '../../../components/public-owner-portal';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'اتفاقي مع مدار', robots: { index: false } };

export default async function OwnerAgreementPage() {
  await requirePortals();
  return (
    <PortalFrame portal="owner" path="/owner/agreement" title="اتفاقي مع مدار">
      <OwnerPortal page="agreement" />
    </PortalFrame>
  );
}
