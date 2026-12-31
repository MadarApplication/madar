import type { Metadata } from 'next';
import { Account } from '../../components/public-account';

export const metadata: Metadata = { title: 'حسابي', robots: { index: false } };

export default function AccountPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:py-14">
      <h1 className="pb-6 text-display font-semibold">حسابي</h1>
      <Account />
    </div>
  );
}
