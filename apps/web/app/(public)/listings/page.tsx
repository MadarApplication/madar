import { publicListingQuery, readFilters, PUBLIC_PAGE_SIZE } from '@madar/contracts';
import { Button, EmptyState } from '@madar/ui';
import type { Metadata } from 'next';
import { Finder } from '../../components/public-finder';
import { ListingCard } from '../../components/public-listing-card';
import { readDoors, readListings } from '../../lib/public-data';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'العقارات المعروضة',
  description: 'مصانع ومخازن وأراضي صناعية ومحلات للبيع والإيجار، متراجعة من فريق مدار.',
};

export default async function ListingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = Object.fromEntries(
    Object.entries(await searchParams).flatMap(([key, value]) =>
      typeof value === 'string' && value ? [[key, value.slice(0, 40)]] : [],
    ),
  );
  const filters = readFilters(publicListingQuery.parse(raw));
  const query = new URLSearchParams(
    Object.entries(filters).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, String(value)]],
    ),
  );
  const [doors, found] = await Promise.all([readDoors(), readListings(`?${query}`)]);
  const pages = Math.max(1, Math.ceil((found?.total ?? 0) / PUBLIC_PAGE_SIZE));
  const pageHref = (page: number) => {
    const next = new URLSearchParams(query);
    next.set('page', String(page));
    return `/listings?${next}`;
  };
  return (
    <>
      <div className="on-frame bg-frame text-on-frame">
        <div className="mx-auto max-w-6xl px-5 pb-7">
          {/* The key makes a new search start from what the address says. */}
          <Finder key={query.toString()} doors={doors} sector={filters.segment} wanted={filters} />
        </div>
      </div>
      <section aria-labelledby="results" className="mx-auto max-w-6xl px-5 pt-10 pb-16">
        <h1 id="results" className="text-title font-semibold">
          {found ? `العقارات المعروضة: ${found.total}` : 'العقارات المعروضة'}
        </h1>
        {!found ? (
          <p role="alert" className="pt-3 text-muted">
            مقدرناش نجيب العقارات دلوقتي، جرّب بعد شوية.
          </p>
        ) : found.listings.length === 0 ? (
          <div className="mt-5 rounded-panel border border-line bg-surface">
            <EmptyState
              title="مفيش عقار بالمواصفات دي دلوقتي"
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button asChild variant="primary">
                    <a href={`/request?${query}`}>سيب طلبك</a>
                  </Button>
                  <Button asChild>
                    <a href="/listings">شوف كل العقارات</a>
                  </Button>
                </div>
              }
            >
              جرّب تشيل شرط من البحث، أو قول لنا بتدور على إيه.
            </EmptyState>
          </div>
        ) : (
          <div className="grid gap-5 pt-5 sm:grid-cols-2 lg:grid-cols-3">
            {found.listings.map((l, i) => (
              <ListingCard key={l.slug} listing={l} eager={i === 0} />
            ))}
          </div>
        )}
        {pages > 1 && (
          <nav aria-label="صفحات النتايج" className="flex items-center gap-3 pt-6">
            {filters.page > 1 && (
              <Button asChild>
                <a href={pageHref(filters.page - 1)}>الأحدث</a>
              </Button>
            )}
            <span className="text-muted">
              صفحة {filters.page} من {pages}
            </span>
            {filters.page < pages && (
              <Button asChild>
                <a href={pageHref(filters.page + 1)}>الأقدم</a>
              </Button>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
