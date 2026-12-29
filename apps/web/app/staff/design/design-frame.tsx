'use client';
import { type Crumb, IconButton, useLang } from '@madar/ui';
import { Languages, Moon, Sun } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { Frame } from '../../components/staff-shell';
import { chooseLang, LANG_NAMES } from '../../i18n/choice';
import { useAddress } from '../../lib/list-address';
import { DEMO_ME } from './demo';

/** Two languages for text that exists only on the design pages. */
export function useSay() {
  const english = useLang() === 'en';
  return (ar: string, en: string) => (english ? en : ar);
}

/**
 * The frame of the internal design pages. Only here can the dark theme be seen (D-32). It is set on
 * the whole document, because menus and dialogs are drawn outside this frame, and it goes away
 * with the page.
 */
export function DesignFrame({
  title,
  current,
  children,
}: {
  title: string;
  /** To show a real page's place in the menu. */
  current?: string;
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
    ...(title ? [{ label: title }] : []),
  ];
  return (
    <Frame
      me={DEMO_ME}
      demo
      crumbs={crumbs}
      {...(current && { current })}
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
