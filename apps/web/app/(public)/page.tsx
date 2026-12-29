import { PublicHero } from '../components/public-hero';

/** Tells search engines who runs the site. Property pages add their own record in module 2.6. */
const organisation = () => ({
  '@context': 'https://schema.org',
  '@type': 'RealEstateAgent',
  name: 'مدار',
  url: process.env.PUBLIC_BASE_URL,
  areaServed: ['العاشر من رمضان', 'مدينة نصر', 'التجمع الخامس'],
});

/** Until module 2.6 there is nothing to search. The full design is at `/design/home` on the staff site. */
// Rendered per request: the address comes from the environment, not from the build.
export const dynamic = 'force-dynamic';

export default function HomePage() {
  return (
    <PublicHero>
      <script
        type="application/ld+json"
        // Escaped, so no text inside can close the script element.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(organisation()).replaceAll('<', '\\u003c'),
        }}
      />
      {/* Fixed line breaks on phones, like the headline, so a late font moves nothing. */}
      <p className="py-2 text-lead">
        <span className="max-md:block">الموقع لسه بيتبني،</span>{' '}
        <span className="max-md:block">ومفيش عقارات معروضة دلوقتي.</span>
      </p>
    </PublicHero>
  );
}
