import { content } from '@madar/contracts';
import type { Metadata } from 'next';
import { RequestForm } from '../../components/public-request-forms';
import { readDoors } from '../../lib/public-data';
import { readPublic } from '../../lib/server-api';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'سيب طلبك',
  description: 'قول لنا بتدور على إيه: مصنع أو مخزن أو أرض أو محل، وفين، وهنكلمك.',
};

export default async function RequestPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const one = (name: string) => (typeof raw[name] === 'string' ? raw[name] : '');
  const [doors, privacy] = await Promise.all([
    readDoors(),
    readPublic('/content/privacy/current', content),
  ]);
  const segment = one('segment') === 'commercial' ? 'commercial' : 'industrial';
  // Only a choice that the lists offer is carried over from the address.
  const known = (options: { value: string }[], value: string) =>
    options.some((o) => o.value === value) ? value : '';
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:py-14">
      <h1 className="text-display font-semibold">سيب طلبك</h1>
      <p className="pt-2 pb-6 text-muted">قول لنا بتدور على إيه، وحد من فريق مدار هيكلمك. ببلاش.</p>
      {privacy ? (
        <RequestForm
          doors={doors}
          privacyVersionId={privacy.id}
          wanted={{
            segment,
            operation: one('operation') === 'sale' ? 'sale' : 'rent',
            type: known(doors[segment].types, one('type')),
            area: known(doors[segment].areas, one('area')),
          }}
        />
      ) : (
        <p role="alert">مقدرناش نفتح الفورم دلوقتي، جرّب بعد شوية.</p>
      )}
    </div>
  );
}
