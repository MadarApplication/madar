import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { HomePreview } from './home-preview';

export const metadata: Metadata = { title: 'تصميم الصفحة الرئيسية' };
export const dynamic = 'force-dynamic';

/** Internal. Uses invented DEMO data, so it must not exist in production. */
export default function HomePreviewPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <HomePreview />;
}
