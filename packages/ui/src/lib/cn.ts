import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Our text sizes are custom names. Without this, `text-body` would be mistaken for a colour.
const SIZES = 'caption body input section lead title figure display hero'.split(' ');
const merge = extendTailwindMerge({
  extend: { classGroups: { 'font-size': [{ text: SIZES }] } },
});

export const cn = (...classes: ClassValue[]) => merge(clsx(classes));
