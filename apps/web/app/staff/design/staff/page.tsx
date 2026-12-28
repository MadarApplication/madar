import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StaffPreview } from './staff-preview';

export const metadata: Metadata = { title: 'تصميم صفحة الموظفين' };
export const dynamic = 'force-dynamic';

/** Internal: the staff page with a full, invented team. */
export default function StaffDesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <StaffPreview />;
}
