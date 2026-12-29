import {
  content,
  disclosureResponse,
  publicListingView,
  type PublicListing,
} from '@madar/contracts';
import { Button, DateText, Money, PropertyDrawing, StatusTag } from '@madar/ui';
import { MapPin, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ViewingForm } from '../../../components/public-request-forms';
import { ListingCard } from '../../../components/public-listing-card';
import {
  drawingOf,
  listingFacts,
  listingTitle,
  photoUrl,
} from '../../../components/public-listing-text';
import { askPublic, readPublic } from '../../../lib/server-api';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };
const read = cache((slug: string) =>
  askPublic(`/public/listings/${encodeURIComponent(slug)}`, publicListingView),
);

const address = (path: string) => `${process.env.PUBLIC_BASE_URL}${path}`;
const summary = (l: PublicListing) =>
  [...listingFacts(l).map((f) => `${f.label}: ${f.value}`), 'ملكية موثقة'].join('، ');

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const found = await read((await params).slug);
  if (!found) return {};
  if (!found.available) return { title: 'العقار مش متاح', robots: { index: false } };
  const l = found.listing;
  const price = l.price ? `${Number(BigInt(l.price) / 100n).toLocaleString('en-US')} جنيه` : '';
  const title = `${listingTitle(l)}، ${price}`;
  const image = l.photos[0];
  return {
    title,
    description: summary(l),
    alternates: { canonical: address(`/listings/${l.slug}`) },
    // What a shared link shows: the picture, the title and the price.
    openGraph: {
      title,
      description: summary(l),
      url: address(`/listings/${l.slug}`),
      ...(image && { images: [{ url: address(photoUrl(image.id)), ...image }] }),
    },
  };
}

export default async function ListingPage({ params }: Params) {
  const found = await read((await params).slug);
  if (!found) notFound();
  if (!found.available) return <Withdrawn similar={found.similar} />;
  const l = found.listing;
  const [terms, privacy] = await Promise.all([
    readPublic(`/public/listings/${encodeURIComponent(l.slug)}/disclosure`, disclosureResponse),
    readPublic('/content/privacy/current', content),
  ]);
  const similar = `/request?${new URLSearchParams({
    segment: l.segment,
    operation: l.operation,
    type: l.type,
    area: l.area,
  })}`;
  const record = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: listingTitle(l),
    url: address(`/listings/${l.slug}`),
    ...(l.publishedAt && { datePosted: l.publishedAt }),
    ...(l.photos.length > 0 && { image: l.photos.map((p) => address(photoUrl(p.id))) }),
    ...(l.price && {
      offers: {
        '@type': 'Offer',
        price: String(Number(BigInt(l.price)) / 100),
        priceCurrency: 'EGP',
        businessFunction: l.operation === 'sale' ? 'Sell' : 'LeaseOut',
      },
    }),
  };
  return (
    <article className="mx-auto max-w-6xl px-5 pt-8 pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(record).replaceAll('<', '\\u003c') }}
      />
      <header className="flex flex-col gap-2">
        <p className="flex items-center gap-1 text-muted">
          <MapPin aria-hidden className="size-4" />
          {l.areaName}
        </p>
        <h1 className="text-display font-semibold text-balance">{listingTitle(l)}</h1>
        <p className="flex flex-wrap items-center gap-3">
          <StatusTag tone="success">ملكية موثقة</StatusTag>
          <bdi dir="ltr" className="text-caption text-muted">
            {l.refNo}
          </bdi>
        </p>
      </header>
      <div className="grid gap-8 pt-6 lg:grid-cols-[3fr_2fr]">
        <div className="flex min-w-0 flex-col gap-4">
          {l.photos.length === 0 ? (
            <figure className="overflow-hidden rounded-panel border border-line bg-sunken">
              <PropertyDrawing property={drawingOf(l)} />
              <figcaption className="px-4 py-2 text-caption text-muted">
                رسم توضيحي، مش صورة للعقار.
              </figcaption>
            </figure>
          ) : (
            l.photos.map((p, i) => (
              // Already reduced for the public, so no image service is needed.
              <img
                key={p.id}
                src={photoUrl(p.id)}
                alt={`صورة ${i + 1} من ${l.photos.length}`}
                width={p.width}
                height={p.height}
                loading={i === 0 ? 'eager' : 'lazy'}
                className="h-auto w-full rounded-panel border border-line"
              />
            ))
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="rounded-panel border border-line bg-surface p-5">
            <p className="text-caption text-muted">
              {l.operation === 'sale' ? 'للبيع' : 'إيجار شهري'}
            </p>
            {l.price && <Money piastres={l.price} className="text-display font-semibold" />}
            {l.priceAt && (
              <p className="text-caption text-muted">
                السعر بتاريخ <DateText value={l.priceAt} />
              </p>
            )}
            <p className="flex gap-2 pt-4">
              <ShieldCheck aria-hidden className="mt-1 size-5 shrink-0 text-accent-text" />
              <span>البحث والمعاينة ببلاش. العقار اتراجع من اتنين من فريق مدار.</span>
            </p>
            <p className="flex flex-wrap gap-2 pt-4">
              <Button asChild variant="primary">
                <a href="#viewing">اطلب معاينة</a>
              </Button>
              <Button asChild>
                <a href={similar}>عايز حاجة شبهه</a>
              </Button>
            </p>
          </div>
          <section
            aria-labelledby="facts"
            className="rounded-panel border border-line bg-surface p-5"
          >
            <h2 id="facts" className="text-section font-semibold">
              المواصفات
            </h2>
            <dl className="pt-3">
              {listingFacts(l).map((f) => (
                <div
                  key={f.label}
                  className="flex justify-between gap-4 border-t border-line py-2.5"
                >
                  <dt className="text-muted">{f.label}</dt>
                  <dd className="font-medium">{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section
            id="viewing"
            aria-labelledby="viewing-title"
            className="scroll-mt-4 rounded-panel border border-line bg-surface p-5"
          >
            <h2 id="viewing-title" className="pb-3 text-section font-semibold">
              اطلب معاينة
            </h2>
            {terms?.disclosure && privacy ? (
              <ViewingForm
                slug={l.slug}
                disclosure={terms.disclosure}
                privacyVersionId={privacy.id}
              />
            ) : (
              <p>
                طلب المعاينة للعقار ده مش متاح من الموقع دلوقتي.{' '}
                <a href={similar} className="font-semibold text-accent-text underline">
                  سيب طلبك
                </a>{' '}
                وهنكلمك.
              </p>
            )}
          </section>
        </div>
      </div>
    </article>
  );
}

/** BR-58: the address still answers, says so, and offers what is like it. */
function Withdrawn({ similar }: { similar: PublicListing[] }) {
  return (
    <div className="mx-auto max-w-6xl px-5 pt-10 pb-16">
      <h1 className="text-display font-semibold">العقار ده مش متاح دلوقتي</h1>
      <p className="pt-2 text-muted">
        {similar.length > 0 ? 'دي عقارات شبهه:' : 'مفيش عقارات شبهه معروضة دلوقتي.'}
      </p>
      <div className="grid gap-5 pt-5 sm:grid-cols-2 lg:grid-cols-3">
        {similar.map((l) => (
          <ListingCard key={l.slug} listing={l} />
        ))}
      </div>
      <p className="flex flex-wrap gap-x-6 pt-6">
        <a href="/request" className="font-semibold text-accent-text underline">
          سيب طلبك
        </a>
        <a href="/listings" className="font-semibold text-accent-text underline">
          كل العقارات المعروضة
        </a>
      </p>
    </div>
  );
}
