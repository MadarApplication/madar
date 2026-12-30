import { content, referenceResponse } from '@madar/contracts';
import type { Metadata } from 'next';
import { ReferForm } from '../../components/public-request-forms';
import { readPublic } from '../../lib/server-api';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'رشّح عقار',
  description: 'تعرف مالك عنده مصنع أو مخزن أو أرض أو محل؟ رشّحه لمدار.',
};

export default async function ReferPage() {
  const [reference, privacy] = await Promise.all([
    readPublic('/reference', referenceResponse),
    readPublic('/content/privacy/current', content),
  ]);
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:py-14">
      <h1 className="text-display font-semibold">رشّح عقار</h1>
      <p className="pt-2 pb-6 text-muted">تعرف مالك عنده عقار للإيجار أو للبيع؟ قول لنا عليه.</p>
      {reference && privacy ? (
        <ReferForm
          privacyVersionId={privacy.id}
          types={reference.propertyTypes.map((t) => ({ value: t.code, label: t.nameAr }))}
          areas={reference.areas.map((a) => ({ value: a.code, label: a.nameAr }))}
        />
      ) : (
        <p role="alert">مقدرناش نفتح الفورم دلوقتي، جرّب بعد شوية.</p>
      )}
    </div>
  );
}
