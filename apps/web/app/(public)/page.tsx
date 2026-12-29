import { Button } from '@madar/ui';
import { Check } from 'lucide-react';
import { Finder } from '../components/public-finder';
import { ListingCard } from '../components/public-listing-card';
import { PublicHero } from '../components/public-hero';
import { readDoors, readListings } from '../lib/public-data';

/** Tells search engines who runs the site. */
const organisation = () => ({
  '@context': 'https://schema.org',
  '@type': 'RealEstateAgent',
  name: 'مدار',
  url: process.env.PUBLIC_BASE_URL,
  areaServed: ['العاشر من رمضان', 'مدينة نصر', 'التجمع الخامس'],
});

// Rendered per request: what is on offer changes, and the address comes from the environment.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [doors, found] = await Promise.all([readDoors(), readListings()]);
  const newest = found?.listings.slice(0, 6) ?? [];
  return (
    <>
      <script
        type="application/ld+json"
        // Escaped, so no text inside can close the script element.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(organisation()).replaceAll('<', '\\u003c'),
        }}
      />
      <PublicHero>
        <Finder doors={doors} sector="industrial" />
      </PublicHero>
      <section aria-labelledby="newest" className="mx-auto max-w-6xl px-5 pt-12 pb-16">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <h2 id="newest" className="text-title font-semibold">
            أحدث العقارات
          </h2>
          {found && found.total > newest.length && (
            <Button asChild>
              <a href="/listings">شوف الكل ({found.total})</a>
            </Button>
          )}
        </div>
        {newest.length === 0 ? (
          <p className="pt-3 text-muted">
            {found ? 'مفيش عقارات معروضة دلوقتي.' : 'مقدرناش نجيب العقارات دلوقتي، جرّب بعد شوية.'}
          </p>
        ) : (
          <div className="grid gap-5 pt-5 sm:grid-cols-2 lg:grid-cols-3">
            {newest.map((l, i) => (
              <ListingCard key={l.slug} listing={l} eager={i === 0} />
            ))}
          </div>
        )}
        <p className="pt-5 text-caption text-muted">
          العنوان ورقم القطعة وبيانات المالك مش بتتنشر. الرسومات توضيحية لما العقار مالوش صور.
        </p>
      </section>
      <Reviewed />
    </>
  );
}

/** BR-29 and BR-30, in the visitor's words. */
function Reviewed() {
  return (
    <section aria-labelledby="reviewed" className="border-y border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-16 md:grid-cols-[2fr_3fr]">
        <div>
          <h2 id="reviewed" className="text-display font-semibold text-balance">
            مفيش عقار بينزل بموافقة شخص واحد
          </h2>
          <p className="max-w-md pt-3 text-muted">
            كل عقار بيتراجع من اتنين مختلفين من فريق مدار قبل ما يتعرض.
          </p>
        </div>
        <ul className="divide-y divide-line border-y border-line">
          {[
            ['مستندات الملكية', 'مين المالك، والعقار فعلًا باسمه.'],
            ['صفة اللي بيعرض', 'مالك، أو معاه توكيل أو تفويض يسمح له يعرض.'],
            ['خصوصية المكان', 'العنوان ورقم القطعة وبيانات المالك مش بتتنشر.'],
          ].map(([title, text]) => (
            <li key={title} className="flex gap-4 py-5">
              <span
                aria-hidden
                className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-accent text-accent-text"
              >
                <Check className="size-4" strokeWidth={3} />
              </span>
              <div>
                <h3 className="text-lead font-semibold">{title}</h3>
                <p className="text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
