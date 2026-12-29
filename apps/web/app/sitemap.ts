import { publicListingPage } from '@madar/contracts';
import type { MetadataRoute } from 'next';
import { askPublic } from './lib/server-api';

export const dynamic = 'force-dynamic';

/** A sitemap may hold 50,000 addresses. Long before that it needs splitting. */
const MOST_PAGES = 100;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ['/', '/listings', '/legal/privacy'];
  for (let page = 1; page <= MOST_PAGES; page++) {
    // An outage fails the sitemap: an empty one would tell search engines that all is gone.
    const found = await askPublic(`/public/listings?page=${page}`, publicListingPage);
    if (!found || found.listings.length === 0) break;
    paths.push(...found.listings.map((l) => `/listings/${l.slug}`));
  }
  return paths.map((path) => ({ url: `${process.env.PUBLIC_BASE_URL}${path}` }));
}
