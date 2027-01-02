import type { Metadata } from 'next';
import { BrokerPortal } from '../../../components/public-broker-portal';
import { PortalFrame } from '../../../components/public-portal-frame';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'صفقاتي', robots: { index: false } };

export default async function BrokerDealsPage() {
  await requirePortals();
  return (
    <PortalFrame portal="broker" path="/broker/deals" title="صفقاتي">
      <BrokerPortal page="deals" />
    </PortalFrame>
  );
}
