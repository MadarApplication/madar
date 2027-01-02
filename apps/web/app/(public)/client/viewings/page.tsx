import type { Metadata } from 'next';
import { ClientPortal } from '../../../components/public-client-portal';
import { requirePortals } from '../../../lib/portals';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'معايناتي', robots: { index: false } };

export default async function ClientViewingsPage() {
  await requirePortals();
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:py-14">
      <h1 className="pb-2 text-display font-semibold">معايناتي</h1>
      <nav aria-label="حسابك" className="flex gap-6 pb-6">
        <a
          href="/client"

          className="min-h-11 content-center text-muted hover:text-ink hover:underline"
        >
          طلباتي
        </a>
        <a
          href="/client/viewings"
          aria-current="page"
          className="min-h-11 content-center font-semibold"
        >
          معايناتي
        </a>
        <a
          href="/account"

          className="min-h-11 content-center text-muted hover:text-ink hover:underline"
        >
          حسابي
        </a>
      </nav>
      <ClientPortal page="viewings" />
    </div>
  );
}
