'use client';
import { type Lang, LangProvider } from '@madar/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Direction } from 'radix-ui';
import { type ReactNode, useState } from 'react';
import { ApiFailure } from '../lib/api';

export function Providers({ lang, children }: { lang: Lang; children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // A refusal will not change by asking again. A lost connection might.
            retry: (count, error) => count < 2 && error instanceof ApiFailure && error.isTemporary,
          },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <LangProvider lang={lang}>
      <Direction.Provider dir={lang === 'en' ? 'ltr' : 'rtl'}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </Direction.Provider>
    </LangProvider>
  );
}
