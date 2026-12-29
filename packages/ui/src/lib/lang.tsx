'use client';
import { createContext, type ReactNode, useContext } from 'react';
import { ar } from '../text/ar';
import { en } from '../text/en';

/** Arabic is the default. English exists for the staff workspace only (D-31). */
export type Lang = 'ar' | 'en';
const TEXT = { ar, en };

const LangContext = createContext<Lang>('ar');
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}
export const useLang = () => useContext(LangContext);
/** The words that belong to the components themselves, such as "close". */
export const useUiText = () => TEXT[useLang()];
