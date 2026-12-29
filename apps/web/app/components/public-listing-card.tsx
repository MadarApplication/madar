import type { PublicListing } from '@madar/contracts';
import { PropertyCard, PropertyDrawing } from '@madar/ui';
import { cardFacts, drawingOf, listingTitle, photoUrl } from './public-listing-text';

/** One listing as the public sees it. The team sees the same card before publishing. */
export function ListingCard({
  listing: l,
  photoBase,
  eager = false,
}: {
  listing: PublicListing;
  photoBase?: string;
  eager?: boolean;
}) {
  const first = l.photos[0];
  return (
    <PropertyCard
      href={`/listings/${l.slug}`}
      title={listingTitle(l)}
      area={l.areaName}
      operation={l.operation}
      pricePiastres={l.price ?? '0'}
      refNo={l.refNo}
      specs={cardFacts(l)}
      image={
        first ? (
          // Already reduced for the public, so no image service is needed.
          <img
            src={photoUrl(first.id, photoBase)}
            alt=""
            width={first.width}
            height={first.height}
            loading={eager ? 'eager' : 'lazy'}
          />
        ) : (
          <PropertyDrawing property={drawingOf(l)} />
        )
      }
    />
  );
}
