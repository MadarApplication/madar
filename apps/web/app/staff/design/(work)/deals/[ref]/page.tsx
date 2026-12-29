import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DealScreen } from './deal-screen';

export const metadata: Metadata = { title: 'تصميم صفحة الصفقة' };
export const dynamic = 'force-dynamic';

/** Internal: one deal's own page, with invented data. */
export default async function DealDesignPage({ params }: { params: Promise<{ ref: string }> }) {
  if (process.env.APP_ENV === 'production') notFound();
  return <DealScreen dealRef={(await params).ref} />;
}
