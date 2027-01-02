import { cn } from '@madar/ui';
import type { ReactNode } from 'react';
import { Brand } from './brand';

/** Header and footer of the public site. Links appear here only once their pages exist. */
export function PublicFrame({
  links = [
    { href: '/listings', label: 'العقارات' },
    { href: '/request', label: 'سيب طلبك' },
    { href: '/refer', label: 'رشّح عقار' },
  ],
  children,
}: {
  links?: { href: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-(--z-index-toast) focus:m-2 focus:rounded-control focus:bg-surface focus:p-2"
      >
        تخطّى للمحتوى
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center gap-8 px-5 py-1.5">
          <a href="/" className="flex min-h-11 items-center text-ink">
            <Brand />
          </a>
          {links.length > 0 && (
            // One link fits beside the brand on any screen. More of them wait for room.
            <nav
              aria-label="أقسام الموقع"
              className={cn('flex gap-6', links.length > 1 && 'max-md:hidden')}
            >
              {links.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  className="min-h-11 content-center text-muted hover:text-ink"
                >
                  {l.label}
                </a>
              ))}
            </nav>
          )}
          <a
            href="/login"
            className="ms-auto min-h-11 content-center font-semibold text-accent-text hover:text-ink"
          >
            تسجيل الدخول
          </a>
        </div>
      </header>
      <main id="content" className="flex-1">
        {children}
      </main>
      <footer className="on-frame bg-frame text-on-frame">
        {/* A column on phones, so that a late font cannot move a link to another line. */}
        <div className="mx-auto flex max-w-6xl justify-between gap-x-8 gap-y-3 px-5 py-8 max-md:flex-col md:items-center">
          <Brand suffix="من المصنع للمحل" />
          <p className="text-caption text-on-frame-muted">
            العاشر من رمضان، مدينة نصر، التجمع الخامس
          </p>
          {/* The header has no room for them on a phone. */}
          {links.length > 1 && (
            <nav aria-label="روابط الموقع" className="flex flex-col md:hidden">
              {links.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  className="min-h-11 content-center hover:text-frame-accent"
                >
                  {l.label}
                </a>
              ))}
            </nav>
          )}
          <a
            href="/account"
            className="min-h-11 content-center text-caption hover:text-frame-accent"
          >
            حسابي
          </a>
          <a
            href="/legal/privacy"
            className="min-h-11 content-center text-caption hover:text-frame-accent"
          >
            سياسة الخصوصية
          </a>
        </div>
      </footer>
    </div>
  );
}
