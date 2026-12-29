import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PropertiesScreen } from './properties-screen';

export const metadata: Metadata = { title: 'تصميم العقارات' };
export const dynamic = 'force-dynamic';

/** Internal: the property list, with invented data. */
export default function PropertiesDesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <PropertiesScreen />;
}
