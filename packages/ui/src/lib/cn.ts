import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Our text sizes are custom names. Without this, `text-body` would be mistaken for a colour.
const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            'caption',
            'table',
            'body',
            'input',
            'h3',
            'h2',
            'h1',
            'figure',
            'display',
            'title',
            'hero',
          ],
        },
      ],
    },
  },
});

export const cn = (...classes: ClassValue[]) => merge(clsx(classes));
