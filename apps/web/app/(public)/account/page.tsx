import { referenceResponse } from '@madar/contracts';
import type { Metadata } from 'next';
import { Account } from '../../components/public-account';
import { readPublic } from '../../lib/server-api';

export const metadata: Metadata = { title: 'حسابي', robots: { index: false } };

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const portals = (await readPublic('/reference', referenceResponse))?.portals;
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:py-14">
      <h1 className="pb-6 text-display font-semibold">حسابي</h1>
      {portals && (
        <p className="flex flex-wrap gap-x-6 pb-6">
          <a href="/client" className="font-semibold text-accent-text underline">
            طلباتي ومعايناتي
          </a>
          <a href="/owner" className="font-semibold text-accent-text underline">
            عقاراتي (للمالك)
          </a>
        </p>
      )}
      <Account />
    </div>
  );
}
