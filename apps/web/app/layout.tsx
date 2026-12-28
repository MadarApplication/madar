import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './fonts.css';
import './globals.css';
import { Providers } from './components/providers';

export const metadata: Metadata = {
  title: { default: 'مدار | عقارات صناعية وتجارية', template: '%s | مدار' },
  description:
    'مصانع ومخازن وأراضي صناعية ومحلات في مصر، بمراجعة قبل النشر. البحث والمعاينة ببلاش.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b2343' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        {['arabic', 'latin'].map((subset) => (
          <link
            key={subset}
            rel="preload"
            as="font"
            type="font/woff2"
            href={`/fonts/cairo-${subset}-6.woff2`}
            crossOrigin="anonymous"
          />
        ))}
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
