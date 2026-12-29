import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DealsScreen } from './deals-screen';

export const metadata: Metadata = { title: 'تصميم الصفقات' };
export const dynamic = 'force-dynamic';

/** Internal: the deals list, with invented data. */
export default function DealsDesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <DealsScreen />;
}
