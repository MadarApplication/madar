import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DocumentsPreview } from './documents-preview';

export const metadata: Metadata = { title: 'تصميم المستندات' };
export const dynamic = 'force-dynamic';

/** Internal: the papers of a record, before there is a record that has any. */
export default function DocumentsDesignPage() {
  if (process.env.APP_ENV === 'production') notFound();
  return <DocumentsPreview />;
}
