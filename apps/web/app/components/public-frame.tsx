import type { ReactNode } from 'react';
import { Brand } from './brand';

/** Header and footer of the public site. Links appear here only once their pages exist. */
export function PublicFrame({
  links = [],
  children,
}: {
  links?: { href: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-(--z-index-toast) focus:m-2 focus:bg-surface focus:p-2"
      >
        تخطّى للمحتوى
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center gap-8 px-5 py-2.5">
          <a href="/" className="text-action">
            <Brand />
          </a>
          {links.length > 0 && (
            <nav aria-label="أقسام الموقع" className="flex gap-6 max-md:hidden">
              {links.map((l) => (
                <a key={l.label} href={l.href} className="min-h-11 content-center hover:underline">
                  {l.label}
                </a>
              ))}
            </nav>
          )}
          <a
            href="/login"
            className="ms-auto min-h-11 content-center font-semibold text-action hover:underline"
          >
            تسجيل الدخول
          </a>
        </div>
      </header>
      <main id="content" className="flex-1">
        {children}
      </main>
      <footer className="on-frame bg-frame text-on-frame">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-8">
          <Brand suffix="من المصنع للمحل" />
          <p className="text-caption">العاشر من رمضان، مدينة نصر، التجمع الخامس</p>
          <a href="/legal/privacy" className="min-h-11 content-center text-caption underline">
            سياسة الخصوصية
          </a>
        </div>
      </footer>
    </div>
  );
}
