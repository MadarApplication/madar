import type { Lang } from '@madar/ui';

/**
 * The choice is a cookie, because the server writes the direction of the page into its first line.
 * `__Host-` ties it to the staff hostname, so it can never reach the public site.
 */
export const LANG_COOKIE = '__Host-madar-lang';
/** Each language in its own words, so that someone who needs it can read it. */
export const LANG_NAMES: Record<Lang, string> = { ar: 'العربية', en: 'English' };
/** Set by proxy.ts on every request, over anything a browser may have sent. */
export const LANG_HEADER = 'x-madar-lang';

/** Loads the page again: its title and direction come from the server. */
export function chooseLang(lang: Lang) {
  document.cookie = `${LANG_COOKIE}=${lang}; Path=/; Secure; SameSite=Lax; Max-Age=31536000`;
  window.location.reload();
}
