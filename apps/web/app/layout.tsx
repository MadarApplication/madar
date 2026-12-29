import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './fonts.css';
import './globals.css';
import { Providers } from './components/providers';
import { getLang } from './i18n/server';

export const metadata: Metadata = {
  title: { default: 'مدار | عقارات صناعية وتجارية', template: '%s | مدار' },
  description:
    'مصانع ومخازن وأراضي صناعية ومحلات في مصر، بمراجعة قبل النشر. البحث والمعاينة ببلاش.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#101b2d' };

/** The two files that the first screen needs. The others load when a weight is first used. */
const FIRST_FONTS = {
  ar: ['plex-arabic-400-6', 'plex-arabic-600-6'],
  en: ['inter-latin-6'],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={lang === 'en' ? 'ltr' : 'rtl'}>
      <head>
        {FIRST_FONTS[lang].map((file) => (
          <link
            key={file}
            rel="preload"
            as="font"
            type="font/woff2"
            href={`/fonts/${file}.woff2`}
            crossOrigin="anonymous"
          />
        ))}
      </head>
      <body>
        <Providers lang={lang}>{children}</Providers>
      </body>
    </html>
  );
}
