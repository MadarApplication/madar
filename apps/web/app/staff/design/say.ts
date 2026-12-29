'use client';
import { useLang } from '@madar/ui';

/** Two languages for text that exists only on the design pages. */
export function useSay() {
  const english = useLang() === 'en';
  return (ar: string, en: string) => (english ? en : ar);
}
