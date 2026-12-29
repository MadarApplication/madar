'use client';
import { fieldMessageOf } from '@madar/contracts';
import { useLang } from '@madar/ui';
import { ApiFailure } from '../lib/api';
import { ar } from './ar';
import { en } from './en';

/** The words of the workspace, in the language of the page. */
export const useWords = () => (useLang() === 'en' ? en : ar);

/** What went wrong, by its stable code. The API's own text is Arabic and is for its log readers. */
export function useFailureText() {
  const { errors } = useWords();
  return (error: Error) => errors[error instanceof ApiFailure ? error.code : 'INTERNAL'];
}

/** The message beside a field. The shared schemas carry it in Arabic. */
export function useFieldText() {
  const { fields } = useWords();
  return (message: string | undefined) => {
    const key = message && fieldMessageOf(message);
    return key ? fields[key] : message;
  };
}

export function useTypeName() {
  const { propertyTypes } = useWords();
  return (type: { code: string; nameAr: string }) => propertyTypes[type.code] ?? type.nameAr;
}

/** Areas are stored in Arabic. A code without an English name shows the Arabic one. */
export function useAreaName() {
  const { areas } = useWords();
  return (area: { code?: string | undefined; nameAr: string }) =>
    (area.code && areas[area.code]) || area.nameAr;
}
