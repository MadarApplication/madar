import type { Lang } from '@madar/ui';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { ar, type Words } from './ar';
import { LANG_HEADER } from './choice';
import { en } from './en';

/** The language that proxy.ts decided for this request. Always Arabic on the public site. */
export const getLang = async (): Promise<Lang> =>
  (await headers()).get(LANG_HEADER) === 'en' ? 'en' : 'ar';
export const getWords = async () => ((await getLang()) === 'en' ? en : ar);

/** "Staff | Madar". The public site's own title pattern is in Arabic, so this replaces it. */
export async function staffMetadata(title: (words: Words) => string): Promise<Metadata> {
  const words = await getWords();
  return { title: { absolute: `${title(words)} | ${words.brand}` } };
}
