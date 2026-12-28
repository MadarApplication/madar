import type { MetadataRoute } from 'next';

export const dynamic = 'force-dynamic';

/** Published properties join this list in module 2.6. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/legal/privacy'].map((path) => ({ url: `${process.env.PUBLIC_BASE_URL}${path}` }));
}
