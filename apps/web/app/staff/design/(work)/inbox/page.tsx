import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { InboxScreen } from './inbox-screen';

export const metadata: Metadata = { title: 'تصميم صندوق الوارد' };
export const dynamic = 'force-dynamic';

/** Internal: the requests board and table, with invented data. */
export default function InboxDesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <InboxScreen />;
}
