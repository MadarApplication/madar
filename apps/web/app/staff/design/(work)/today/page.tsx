import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TodayScreen } from './today-screen';

export const metadata: Metadata = { title: 'تصميم الرئيسية' };
export const dynamic = 'force-dynamic';

/** Internal: the staff home, with invented data. */
export default function TodayDesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <TodayScreen />;
}
