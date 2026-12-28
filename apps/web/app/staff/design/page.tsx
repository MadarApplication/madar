import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DesignShowcase } from './showcase';

export const metadata: Metadata = { title: 'نظام التصميم' };
export const dynamic = 'force-dynamic';

/** Internal. Uses invented DEMO data, so it must not exist in production. */
export default function DesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <DesignShowcase />;
}
