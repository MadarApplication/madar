import type { Metadata } from 'next';
import { BrokerPortal } from '../../components/public-broker-portal';
import { PortalFrame } from '../../components/public-portal-frame';
import { requirePortals } from '../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'بوابة الوسيط', robots: { index: false } };

export default async function BrokerHomePage() {
  await requirePortals();
  return (
    <PortalFrame portal="broker" path="/broker" title="بوابة الوسيط">
      <BrokerPortal page="home" />
    </PortalFrame>
  );
}
