'use client';
import { useLang } from '@madar/ui';
import { Languages } from 'lucide-react';
import { chooseLang, LANG_NAMES } from '../i18n/choice';

/** Before signing in there is no account menu. The button is written in the language it leads to. */
export function LanguageButton() {
  const other = useLang() === 'en' ? 'ar' : 'en';
  return (
    <button
      type="button"
      lang={other}
      onClick={() => chooseLang(other)}
      className="inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-on-frame transition-colors hover:bg-frame-hover md:min-h-9"
    >
      <Languages aria-hidden className="size-4" />
      {LANG_NAMES[other]}
    </button>
  );
}
