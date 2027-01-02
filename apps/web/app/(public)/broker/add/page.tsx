import type { Metadata } from 'next';
import { BrokerPortal } from '../../../components/public-broker-portal';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'إضافة عقار', robots: { index: false } };

export default async function BrokerAddPage() {
  await requirePortals();
  return (
    <PortalFrame portal="broker" path="/broker/add" title="إضافة عقار">
      <BrokerPortal page="add" />
    </PortalFrame>
  );
}
