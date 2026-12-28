import type { MetadataRoute } from 'next';

export const dynamic = 'force-dynamic';

/** Only production may be indexed. */
export default function robots(): MetadataRoute.Robots {
  if (process.env.APP_ENV !== 'production') return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: `${process.env.PUBLIC_BASE_URL}/sitemap.xml`,
  };
}
