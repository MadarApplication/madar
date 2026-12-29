'use client';
import type { Me } from '@madar/contracts';
import { type Crumb, IconButton, useLang } from '@madar/ui';
import { Languages, Moon, Sun } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { type NavItem, visibleNav } from '../../components/staff-nav';
import { Frame } from '../../components/staff-shell';
import { chooseLang, LANG_NAMES } from '../../i18n/choice';
import { useAddress } from '../../lib/list-address';
import { DEMO_ME } from './demo';
import { useSay } from './say';

export { useSay };

/** The demo screens, in the places of the menu where the real ones will be. */
const DEMOS: Partial<Record<NavItem['label'], string>> = {
  home: '/design/today',
  inbox: '/design/inbox',
  viewings: '/design/viewings',
  properties: '/design/properties',
  deals: '/design/deals',
  staff: '/design/staff',
};

/**
 * The frame of the internal design pages. Only here can the dark theme be seen (D-32). It is set on
 * the whole document, because menus and dialogs are drawn outside this frame, and it goes away
 * with the page. The menu here leads to the demo screens. The real menu never does.
 */
export function DesignFrame({
  title,
  parent,
  current,
  me = DEMO_ME,
  counts,
  children,
}: {
  title: string;
  /** Between the design pages and this one. */
  parent?: Crumb;
  /** The address of the open demo, to mark its place in the menu. */
  current?: string;
  /** Who is looking. The menu follows their role. */
  me?: Me;
  counts?: Partial<Record<NavItem['label'], NonNullable<NavItem['count']>>>;
  children: ReactNode;
}) {
  const say = useSay();
  const lang = useLang();
  const [params, change] = useAddress();
  const dark = params.get('theme') === 'dark';
  useEffect(() => {
    if (!dark) return;
    document.documentElement.dataset.theme = 'dark';
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [dark]);
  const crumbs: Crumb[] = [
    { label: say('التصميم', 'Design'), href: '/design' },
    ...(parent ? [parent] : []),
    ...(title ? [{ label: title }] : []),
  ];
  const groups = visibleNav(me.permissions).map((group) => ({
    ...group,
    items: group.items.map(({ href: _real, ...item }) => {
      const href = DEMOS[item.label];
      const count = counts?.[item.label];
      return {
        ...item,
        // The theme goes along, so that a whole tour can be made in the dark.
        ...(href && { href: href + (dark ? '?theme=dark' : '') }),
        ...(count && { count }),
      };
    }),
  }));
  return (
    <Frame
      me={me}
      groups={groups}
      demo
      crumbs={crumbs}
      {...(current && { current: current + (dark ? '?theme=dark' : '') })}
      tools={
        <>
          <IconButton
            label={dark ? say('الوضع الفاتح', 'Light theme') : say('الوضع الغامق', 'Dark theme')}
            onClick={() => change({ theme: dark ? null : 'dark' })}
            className="max-md:text-on-frame"
          >
            {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
          </IconButton>
          <IconButton
            label={LANG_NAMES[lang === 'ar' ? 'en' : 'ar']}
            onClick={() => chooseLang(lang === 'ar' ? 'en' : 'ar')}
            className="max-md:text-on-frame"
          >
            <Languages aria-hidden />
          </IconButton>
        </>
      }
    >
      {children}
    </Frame>
  );
}
