import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ViewingsScreen } from './viewings-screen';

export const metadata: Metadata = { title: 'تصميم المعاينات' };
export const dynamic = 'force-dynamic';

/** Internal: the viewings of a week, with invented data. */
export default function ViewingsDesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <ViewingsScreen />;
}
