import { cn } from '@madar/ui';
import type { ReactNode } from 'react';

const LINKS = {
  broker: [
    { href: '/broker', label: 'الرئيسية' },
    { href: '/broker/properties', label: 'عقاراتي' },
    { href: '/broker/add', label: 'إضافة عقار' },
    { href: '/broker/deals', label: 'صفقاتي' },
    { href: '/refer', label: 'رشّح عقار' },
    { href: '/account', label: 'حسابي' },
  ],
  client: [
    { href: '/client', label: 'طلباتي' },
    { href: '/client/viewings', label: 'معايناتي' },
    { href: '/account', label: 'حسابي' },
  ],
  owner: [
    { href: '/owner', label: 'الرئيسية' },
    { href: '/owner/properties', label: 'عقاراتي' },
    { href: '/owner/add', label: 'إضافة عقار' },
    { href: '/owner/requests', label: 'الطلبات الواردة' },
    { href: '/owner/protections', label: 'العملاء المحميون' },
    { href: '/owner/access', label: 'صلاحيات الدخول' },
    { href: '/owner/agreement', label: 'اتفاقي' },
    { href: '/account', label: 'حسابي' },
  ],
};

/** The light shell of a portal, inside the public site. */
export function PortalFrame({
  portal,
  path,
  title,
  children,
}: {
  portal: keyof typeof LINKS;
  path: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:py-14">
      <h1 className="pb-2 text-display font-semibold">{title}</h1>
      <nav aria-label="حسابك" className="flex flex-wrap gap-x-6 pb-6">
        {LINKS[portal].map((l) => (
          <a
            key={l.href}
            href={l.href}
            aria-current={l.href === path ? 'page' : undefined}
            className={cn(
              'min-h-11 content-center',
              l.href === path ? 'font-semibold' : 'text-muted hover:text-ink',
            )}
          >
            {l.label}
          </a>
        ))}
      </nav>
      {children}
    </div>
  );
}
